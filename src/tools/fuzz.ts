import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { relativePosix } from "../core/paths.js";
import { commandInvocation, terminateCommand } from "../core/spawn-command.js";

import { z } from "zod";

import { ArtifactRepository, atomicWriteFile, atomicWriteJson } from "../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION } from "../core/schemas/index.js";
import type { TestRunResult } from "./testing.js";

const FuzzModeSchema = z.enum(["smoke", "targeted", "deep"]);
export type FuzzMode = z.infer<typeof FuzzModeSchema>;

const FuzzOutcomeSchema = z.enum(["pass", "fail", "crash"]);

/**
 * One generated case and the outcome observed when it was handed to the
 * project's target. `outcome`, `exitCode`, and `signal` are null when the case
 * was generated but never executed (for example because the harness is not
 * configured).
 */
const FuzzCaseSchema = z.object({
  index: z.number().int().min(0),
  input: z.string(),
  kind: z.string().min(1),
  outcome: FuzzOutcomeSchema.nullable(),
  exitCode: z.number().int().nullable(),
  signal: z.string().nullable()
}).strict();

const FuzzInvocationSchema = z.object({
  method: z.literal("argv-file+stdin"),
  description: z.string().min(1),
  caseFileTemplate: z.string().min(1)
}).strict();

const FuzzRunSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  mode: FuzzModeSchema,
  status: z.enum(["passed", "failed", "setup-required", "rejected"]),
  /** Number of cases actually handed to the target (recorded count = executed count). */
  runs: z.number().int().min(0),
  /** Number of cases requested/generated before any budget cap was applied. */
  requestedRuns: z.number().int().min(0),
  seed: z.number().int().min(0),
  timeoutMs: z.number().int().min(1),
  command: z.string().min(1).nullable(),
  invocation: FuzzInvocationSchema,
  reproducibility: z.object({
    seed: z.number().int().min(0),
    casesPath: z.string().min(1),
    logPath: z.string().min(1).nullable(),
    caseCount: z.number().int().min(0),
    /** SHA-256 over the generated inputs, so a replay can be compared byte-for-byte. */
    digest: z.string().min(1)
  }).strict(),
  cases: z.array(FuzzCaseSchema),
  failures: z.array(FuzzCaseSchema),
  exitStatus: z.number().int().nullable(),
  truncated: z.boolean(),
  result: z.unknown().nullable(),
  details: z.string().min(1),
  generatedAt: z.string().datetime({ offset: true })
}).strict();

export type FuzzRun = z.infer<typeof FuzzRunSchema>;
export type FuzzCase = z.infer<typeof FuzzCaseSchema>;

export interface RunFuzzOptions {
  targetDir: string;
  mode?: FuzzMode;
  command?: string | null;
  seed?: number;
  runs?: number;
  timeoutMs?: number;
  approveDeep?: boolean;
}

export interface RunFuzzResult {
  ok: boolean;
  status: FuzzRun["status"];
  path: string;
  run: FuzzRun;
}

const defaultRuns: Record<FuzzMode, number> = { smoke: 100, targeted: 1000, deep: 10000 };
const defaultTimeoutMs = 60_000;

const invocation = {
  method: "argv-file+stdin" as const,
  description:
    "Each generated case is written as raw UTF-8 to a case file. For every case the target command is spawned with that case file's path appended as its final argument, the same raw bytes on stdin, and HYPERFLOW_FUZZ_CASE / HYPERFLOW_FUZZ_CASE_INDEX / HYPERFLOW_FUZZ_SEED in its environment. Exit 0 is pass, a non-zero exit is fail, and termination by a signal (or a spawn error) is crash.",
  caseFileTemplate: ".hyperflow/fuzz/cases/{mode}-{seed}/{index}.txt"
};

export async function hf_run_fuzz(options: RunFuzzOptions): Promise<RunFuzzResult> {
  const root = resolve(options.targetDir);
  const mode = FuzzModeSchema.parse(options.mode ?? "smoke");
  const seed = Math.max(0, Math.trunc(options.seed ?? Date.now()));
  const requestedRuns = Math.max(1, Math.trunc(options.runs ?? defaultRuns[mode]));
  // Bounded modes: never exceed the documented case budget for the mode.
  const runs = Math.min(requestedRuns, defaultRuns[mode]);
  const timeoutMs = Math.max(1, Math.trunc(options.timeoutMs ?? defaultTimeoutMs));
  const repository = new ArtifactRepository(root);
  const generatedAt = new Date().toISOString();
  const directory = join(root, ".hyperflow", "fuzz");
  const caseDirectory = join(directory, "cases", `${mode}-${seed}`);
  await mkdir(caseDirectory, { recursive: true });
  const casesPath = join(directory, `${mode}-${seed}-cases.json`);

  if (mode === "deep" && options.approveDeep !== true) {
    const run = await writeFuzzRun(root, FuzzRunSchema.parse({
      version: CURRENT_SCHEMA_VERSION,
      mode,
      status: "rejected",
      runs: 0,
      requestedRuns,
      seed,
      timeoutMs,
      command: null,
      invocation,
      reproducibility: { seed, casesPath: relativePosix(root, casesPath), logPath: null, caseCount: 0, digest: digestCases([]) },
      cases: [],
      failures: [],
      exitStatus: null,
      truncated: false,
      result: null,
      details: "Deep fuzz requires explicit approval.",
      generatedAt
    }));
    return { ok: false, status: run.run.status, path: run.path, run: run.run };
  }

  const generated = generateCases(seed, runs);
  // The recorded case sequence is the source of truth for replay.
  await atomicWriteJson(casesPath, { version: CURRENT_SCHEMA_VERSION, seed, mode, cases: generated.map(({ index, input, kind }) => ({ index, input, kind })) });

  const testMap = await repository.readTestMap();
  const command = options.command ?? testMap?.fuzz ?? testMap?.property ?? null;
  const digest = digestCases(generated);
  const logPath = join(directory, `fuzz-${mode}-${seed}.log`);

  if (command === null) {
    const run = await writeFuzzRun(root, FuzzRunSchema.parse({
      version: CURRENT_SCHEMA_VERSION,
      mode,
      status: "setup-required",
      runs: 0,
      requestedRuns,
      seed,
      timeoutMs,
      command: null,
      invocation,
      reproducibility: { seed, casesPath: relativePosix(root, casesPath), logPath: null, caseCount: generated.length, digest },
      cases: generated.map((testCase) => ({ ...testCase, outcome: null, exitCode: null, signal: null })),
      failures: [],
      exitStatus: null,
      truncated: false,
      result: null,
      details: "Setup required: no fuzz or property target command is configured in .hyperflow/test-map.json and no command was supplied. Generated cases were recorded but not executed.",
      generatedAt
    }));
    await incrementMetric(repository, "fuzzRuns");
    return { ok: false, status: run.run.status, path: run.path, run: run.run };
  }

  const tokens = splitCommand(command);
  if (tokens.length === 0) {
    const run = await writeFuzzRun(root, FuzzRunSchema.parse({
      version: CURRENT_SCHEMA_VERSION,
      mode,
      status: "setup-required",
      runs: 0,
      requestedRuns,
      seed,
      timeoutMs,
      command,
      invocation,
      reproducibility: { seed, casesPath: relativePosix(root, casesPath), logPath: null, caseCount: generated.length, digest },
      cases: generated.map((testCase) => ({ ...testCase, outcome: null, exitCode: null, signal: null })),
      failures: [],
      exitStatus: null,
      truncated: false,
      result: null,
      details: "Setup required: the configured fuzz target command is empty, so no case could be executed.",
      generatedAt
    }));
    await incrementMetric(repository, "fuzzRuns");
    return { ok: false, status: run.run.status, path: run.path, run: run.run };
  }

  const logSections: string[] = [`$ ${command}`, `seed: ${String(seed)}`, `mode: ${mode}`, `invocation: ${invocation.description}`, ""];
  const deadline = Date.now() + timeoutMs;
  const [executable, ...baseArgs] = tokens;
  const cases: FuzzCase[] = [];
  let truncated = false;
  let exitStatus: number | null = null;

  for (const testCase of generated) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      truncated = true;
      logSections.push(`--- budget reached before case ${String(testCase.index)} ---`, "");
      break;
    }
    const casePath = join(caseDirectory, `${String(testCase.index).padStart(5, "0")}.txt`);
    await writeFile(casePath, testCase.input, "utf8");
    const observed = await runCase({
      root,
      executable: executable ?? "node",
      args: [...baseArgs, casePath],
      input: testCase.input,
      index: testCase.index,
      seed,
      timeoutMs: remaining
    });
    const record: FuzzCase = { ...testCase, outcome: observed.outcome, exitCode: observed.exitCode, signal: observed.signal };
    cases.push(record);
    if (observed.outcome !== "pass") {
      // Prefer the first failing status; a passing run reports its last status.
      if (exitStatus === null || exitStatus === 0) exitStatus = observed.exitCode;
    } else if (exitStatus === null) {
      exitStatus = observed.exitCode;
    }
    logSections.push(
      `--- case ${String(testCase.index)} outcome=${observed.outcome} exit=${String(observed.exitCode ?? observed.signal ?? "unknown")} ---`,
      `input: ${JSON.stringify(testCase.input)}`,
      `stdout: ${observed.stdout}`,
      `stderr: ${observed.stderr}`,
      ""
    );
  }

  await atomicWriteFile(logPath, `${logSections.join("\n")}\n`);
  const failures = cases.filter((testCase) => testCase.outcome !== "pass");
  const status: FuzzRun["status"] = failures.length > 0 ? "failed" : "passed";
  const [firstFailure] = failures;
  const details = failures.length > 0
    ? `Fuzz ${status}: ${String(failures.length)} of ${String(cases.length)} executed case(s) did not pass${firstFailure === undefined ? "" : `; first failure at case ${String(firstFailure.index)} (${firstFailure.outcome ?? "unknown"}) with input ${JSON.stringify(firstFailure.input)}`}.`
    : `Fuzz ${status}: all ${String(cases.length)} executed case(s) passed${truncated ? " before the time budget was reached" : ""}.`;
  const run = await writeFuzzRun(root, FuzzRunSchema.parse({
    version: CURRENT_SCHEMA_VERSION,
    mode,
    status,
    runs: cases.length,
    requestedRuns,
    seed,
    timeoutMs,
    command,
    invocation,
    reproducibility: { seed, casesPath: relativePosix(root, casesPath), logPath: relativePosix(root, logPath), caseCount: generated.length, digest },
    cases,
    failures,
    exitStatus,
    truncated,
    result: null,
    details,
    generatedAt
  }));
  await incrementMetric(repository, "fuzzRuns");
  return { ok: status === "passed", status, path: run.path, run: run.run };
}

interface CaseRunObservation {
  outcome: FuzzCase["outcome"];
  exitCode: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
}

interface RunCaseOptions {
  root: string;
  executable: string;
  args: string[];
  input: string;
  index: number;
  seed: number;
  timeoutMs: number;
}

function runCase(options: RunCaseOptions): Promise<CaseRunObservation> {
  const invocation = commandInvocation(options.executable, options.args, { cwd: options.root });
  return new Promise((resolveRun) => {
    const child = spawn(invocation.command, invocation.args, {
      cwd: options.root,
      shell: false,
      windowsVerbatimArguments: invocation.windowsVerbatimArguments,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        HYPERFLOW_FUZZ_CASE: options.input,
        HYPERFLOW_FUZZ_CASE_INDEX: String(options.index),
        HYPERFLOW_FUZZ_SEED: String(options.seed)
      }
    });
    const timeout = setTimeout(() => terminateCommand(child), Math.max(1, Math.trunc(options.timeoutMs)));
    let stdout = "";
    let stderr = "";
    let settled = false;
    const settle = (observation: CaseRunObservation): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolveRun(observation);
    };
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.on("error", (error) => {
      settle({ outcome: "crash", exitCode: null, signal: null, stdout, stderr: `${stderr}\n${error.message}`.trim() });
    });
    child.on("close", (exitCode, signal) => {
      const outcome: FuzzCase["outcome"] = signal !== null || exitCode === null ? "crash" : exitCode === 0 ? "pass" : "fail";
      settle({ outcome, exitCode, signal, stdout, stderr });
    });
    child.stdin.on("error", () => { /* the target may not read stdin */ });
    child.stdin.end(options.input, "utf8");
  });
}

async function writeFuzzRun(root: string, run: FuzzRun): Promise<{ path: string; run: FuzzRun }> {
  const path = join(root, ".hyperflow", "fuzz", "latest.json");
  await atomicWriteJson(path, run);
  return { path, run };
}

function generateCases(seed: number, runs: number): Array<Pick<FuzzCase, "index" | "input" | "kind">> {
  let state = seed || 1;
  const next = (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state;
  };
  const corpus = ["", " ", "null", "undefined", "0", "-1", "1e309", "[]", "{}", "../", "😀", "' OR 1=1 --"];
  return Array.from({ length: runs }, (_, index) => {
    const value = corpus[next() % corpus.length] ?? "";
    const suffix = String.fromCharCode(32 + (next() % 95));
    return { index, input: `${value}${suffix.repeat(next() % 4)}`, kind: index < corpus.length ? "boundary" : "random" };
  });
}

function digestCases(cases: ReadonlyArray<{ input: string }>): string {
  return createHash("sha256").update(cases.map((testCase) => testCase.input).join("\n"), "utf8").digest("hex");
}

function splitCommand(command: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (const char of command) {
    if ((char === '"' || char === "'") && quote === null) {
      quote = char;
      continue;
    }
    if (char === quote) {
      quote = null;
      continue;
    }
    if (/\s/.test(char) && quote === null) {
      if (current !== "") tokens.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current !== "") tokens.push(current);
  return tokens;
}

async function incrementMetric(repository: ArtifactRepository, metric: "fuzzRuns"): Promise<void> {
  const state = await repository.readState();
  if (state === null) return;
  await repository.writeState({ ...state, updatedAt: new Date().toISOString(), metrics: { ...state.metrics, [metric]: state.metrics[metric] + 1 } });
}

export type FuzzTestRunResult = TestRunResult;
