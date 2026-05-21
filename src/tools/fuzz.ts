import { mkdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

import { z } from "zod";

import { ArtifactRepository, atomicWriteJson } from "../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION } from "../core/schemas/index.js";
import { hf_run_tests, type TestRunResult } from "./testing.js";

const FuzzModeSchema = z.enum(["smoke", "targeted", "deep"]);
export type FuzzMode = z.infer<typeof FuzzModeSchema>;

const FuzzRunSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  mode: FuzzModeSchema,
  status: z.enum(["passed", "failed", "setup-required", "rejected"]),
  runs: z.number().int().min(0),
  seed: z.number().int().min(0),
  timeoutMs: z.number().int().min(1),
  command: z.string().min(1).nullable(),
  reproducibility: z.object({ seed: z.number().int().min(0), casesPath: z.string().min(1), logPath: z.string().min(1).nullable() }).strict(),
  cases: z.array(z.object({ index: z.number().int().min(0), input: z.string(), kind: z.string().min(1) }).strict()),
  result: z.unknown().nullable(),
  details: z.string().min(1),
  generatedAt: z.string().datetime({ offset: true })
}).strict();

export type FuzzRun = z.infer<typeof FuzzRunSchema>;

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

export async function hf_run_fuzz(options: RunFuzzOptions): Promise<RunFuzzResult> {
  const root = resolve(options.targetDir);
  const mode = FuzzModeSchema.parse(options.mode ?? "smoke");
  const seed = Math.max(0, Math.trunc(options.seed ?? Date.now()));
  const runs = Math.max(1, Math.trunc(options.runs ?? defaultRuns[mode]));
  const timeoutMs = Math.max(1, Math.trunc(options.timeoutMs ?? defaultTimeoutMs));
  const repository = new ArtifactRepository(root);
  const generatedAt = new Date().toISOString();
  const directory = join(root, ".hyperflow", "fuzz");
  await mkdir(directory, { recursive: true });
  const casesPath = join(directory, `${mode}-${seed}-cases.json`);

  if (mode === "deep" && options.approveDeep !== true) {
    const run = await writeFuzzRun(root, FuzzRunSchema.parse({
      version: CURRENT_SCHEMA_VERSION,
      mode,
      status: "rejected",
      runs: 0,
      seed,
      timeoutMs,
      command: null,
      reproducibility: { seed, casesPath: relative(root, casesPath), logPath: null },
      cases: [],
      result: null,
      details: "Deep fuzz requires explicit approval.",
      generatedAt
    }));
    return { ok: false, status: run.run.status, path: run.path, run: run.run };
  }

  const cases = generateCases(seed, runs);
  await atomicWriteJson(casesPath, { version: CURRENT_SCHEMA_VERSION, seed, mode, cases });
  const testMap = await repository.readTestMap();
  const command = options.command ?? testMap?.fuzz ?? testMap?.property ?? null;
  const result = command === null ? null : await hf_run_tests({ targetDir: root, command, timeoutMs, logName: `fuzz-${mode}` });
  const status = command === null ? "setup-required" : result?.ok === true ? "passed" : "failed";
  const run = await writeFuzzRun(root, FuzzRunSchema.parse({
    version: CURRENT_SCHEMA_VERSION,
    mode,
    status,
    runs,
    seed,
    timeoutMs,
    command,
    reproducibility: { seed, casesPath: relative(root, casesPath), logPath: result?.logPath === null || result?.logPath === undefined ? null : relative(root, result.logPath) },
    cases: cases.slice(0, Math.min(cases.length, 25)),
    result,
    details: command === null ? "No fuzz or property command is configured in .hyperflow/test-map.json." : `Fuzz ${status} after ${runs} bounded case(s).`,
    generatedAt
  }));
  await incrementMetric(repository, "fuzzRuns");
  return { ok: status === "passed", status, path: run.path, run: run.run };
}

async function writeFuzzRun(root: string, run: FuzzRun): Promise<{ path: string; run: FuzzRun }> {
  const path = join(root, ".hyperflow", "fuzz", "latest.json");
  await atomicWriteJson(path, run);
  return { path, run };
}

function generateCases(seed: number, runs: number): FuzzRun["cases"] {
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

async function incrementMetric(repository: ArtifactRepository, metric: "fuzzRuns"): Promise<void> {
  const state = await repository.readState();
  if (state === null) return;
  await repository.writeState({ ...state, updatedAt: new Date().toISOString(), metrics: { ...state.metrics, [metric]: state.metrics[metric] + 1 } });
}

export type FuzzTestRunResult = TestRunResult;
