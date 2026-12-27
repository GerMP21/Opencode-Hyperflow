import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { commandInvocation, terminateCommand } from "../core/spawn-command.js";

import { detectProjectConventions } from "../adapters/project-conventions.js";
import { detectStack } from "../adapters/stack-detection.js";
import { selectTests, type TestSelection } from "../adapters/test-selection.js";
import { ArtifactRepository, atomicWriteFile, atomicWriteJson } from "../core/artifacts/index.js";
import { collectWorkspaceGates, readWorkspaceManifest, type CollectWorkspaceGatesResult } from "../core/workspace.js";
import { isDeployCommand } from "../core/shell/classify.js";
import {
  CURRENT_SCHEMA_VERSION,
  QualityGatesSchema,
  QualityReportSchema,
  defaultGateSettings,
  gateIds,
  gateNames,
  type GateId,
  type QualityGate,
  type QualityGates,
  type QualityReport,
  type Task,
  type TestMap
} from "../core/schemas/index.js";
import { evaluateVerificationGates } from "./verification-gates.js";
import {
  browserGateDefaults,
  browserGateId,
  browserGateName,
  readGateConfig
} from "./verification-support.js";
export { parseCoveragePercentage } from "./verification-support.js";

import type { ParsedFailures, RunTestsOptions, TestRunResult } from "./test-run-types.js";
export type { ParsedFailures, RunTestsOptions, TestRunResult } from "./test-run-types.js";

export interface VerifyProjectOptions {
  targetDir: string;
  /** Behavior-affecting files to judge for the refactor drift gate (defaults to git diff). */
  changedFiles?: string[];
}

export interface VerifyProjectResult {
  ok: boolean;
  path: string;
  report: QualityReport;
  parsedFailures: ParsedFailures[];
  /** Present for a multi-repository project: the roll-up written in the primary repository. */
  workspaceGates: CollectWorkspaceGatesResult | null;
}

export interface SelectTestsOptions {
  targetDir: string;
}

export interface SelectTestsResult {
  ok: boolean;
  path: string;
  qualityGatesPath: string;
  testMap: TestMap;
  recommendations: string[];
}

export async function hf_select_tests(options: SelectTestsOptions): Promise<SelectTestsResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const stack = await detectStack(root);
  if (stack.status === "unknown") throw new Error("Cannot generate test map: stack is unknown. Run hf-init or answer stack questions first.");
  const conventions = await detectProjectConventions(root);
  const selection = selectTests(stack, conventions);
  const testMap = await repository.writeTestMap(stripRecommendations(selection));
  const qualityGates = await writeQualityGates(root, selection);
  return { ok: true, path: join(root, ".hyperflow", "test-map.json"), qualityGatesPath: qualityGates.path, testMap, recommendations: selection.recommendations };
}

export async function hf_generate_test_command(options: { targetDir: string; task?: Task | null; taskId?: string }): Promise<{ ok: boolean; command: string | null; reason: string }> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const testMap = await repository.readTestMap();
  if (testMap === null) return { ok: false, command: null, reason: "No test-map.json found. Run hf-testmap first." };
  const task = options.task ?? (options.taskId === undefined ? null : (await repository.readTasks())?.tasks.find((candidate) => candidate.id === options.taskId) ?? null);
  const base = testMap.unit ?? testMap.integration ?? testMap.commands.build ?? null;
  if (base === null) return { ok: false, command: null, reason: "No runnable test command is available for the detected stack." };
  if (task === null) return { ok: true, command: base, reason: "Using default unit test command." };
  return { ok: true, command: `${base} -- ${task.filesLikelyTouched.filter((file) => file.includes("test") || file.includes("spec")).join(" ")}`.trim(), reason: `Generated targeted command for ${task.id}.` };
}

export async function hf_run_tests(options: RunTestsOptions): Promise<TestRunResult> {
  const root = resolve(options.targetDir);
  const startedAt = new Date().toISOString();
  if (isDeployCommand(options.command)) {
    const refusal = `Refused to run a deployment command: ${options.command}`;
    await auditDeployRun(root, options.command);
    return {
      ok: false,
      command: options.command,
      exitCode: null,
      signal: null,
      stdout: "",
      stderr: refusal,
      durationMs: 0,
      startedAt,
      finishedAt: new Date().toISOString(),
      logPath: null,
      refused: true,
      reason: refusal
    };
  }
  const started = Date.now();
  const parts = splitCommand(options.command);
  if (parts.length === 0) throw new Error("Cannot run an empty test command.");
  const [executable, ...args] = parts;
  if (executable === undefined) throw new Error("Cannot run an empty test command.");

  const invocation = commandInvocation(executable, args, { cwd: root });

  return new Promise((resolveResult, reject) => {
    const child = spawn(invocation.command, invocation.args, {
      cwd: root,
      shell: false,
      windowsVerbatimArguments: invocation.windowsVerbatimArguments,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    });
    const timeout = setTimeout(() => terminateCommand(child), options.timeoutMs ?? 120_000);
    let stdout = "";
    let stderr = "";
    let settled = false;
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.on("error", (error) => {
      clearTimeout(timeout);
      settled = true;
      const finishedAt = new Date().toISOString();
      const result: TestRunResult = { ok: false, command: options.command, exitCode: null, signal: null, stdout, stderr: `${stderr}\n${error.message}`.trim(), durationMs: Date.now() - started, startedAt, finishedAt, logPath: null };
      void writeRunLog(root, options.logName ?? slug(options.command), result).then((logPath) => {
        resolveResult({ ...result, logPath });
      }).catch(reject);
    });
    child.on("close", (exitCode, signal) => {
      if (settled) return;
      clearTimeout(timeout);
      const finishedAt = new Date().toISOString();
      const result: TestRunResult = { ok: exitCode === 0, command: options.command, exitCode, signal, stdout, stderr, durationMs: Date.now() - started, startedAt, finishedAt, logPath: null };
      void writeRunLog(root, options.logName ?? slug(options.command), result).then((logPath) => {
        resolveResult({ ...result, logPath });
      }).catch(reject);
    });
  });
}

export function hf_parse_failures(result: Pick<TestRunResult, "ok" | "stdout" | "stderr" | "exitCode" | "signal" | "command"> | string): ParsedFailures {
  const ok = typeof result === "string" ? false : result.ok;
  const raw = typeof result === "string" ? result : `${result.stdout}\n${result.stderr}`;
  const command = typeof result === "string" ? null : result.command;
  if (ok) return { ok: true, summary: "Tests passed.", failures: [], command, files: [], assertions: [], likelyRootCause: null, suggestedNextAction: null, setupRequired: false, truncated: false };
  const lines = raw.split(/\r?\n/).map((line) => line.trimEnd()).filter((line) => line.trim() !== "");
  const interesting = lines.filter((line) => /\b(fail|failed|error|expected|received|assert|exception|timeout|not found|missing|enoent)\b/i.test(line));
  const selected = (interesting.length > 0 ? interesting : lines).slice(0, 12);
  const status = typeof result === "string" ? "failed" : `exit ${String(result.exitCode ?? result.signal ?? "unknown")}`;
  const failures = selected.map((line) => line.length > 240 ? `${line.slice(0, 237)}...` : line);
  const assertions = lines.filter((line) => /\b(expected|received|assert|should|toBe|toEqual)\b/i.test(line)).slice(0, 6);
  const files = unique(lines.flatMap((line) => [...line.matchAll(/[\w./-]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|md)/g)].map((match) => match[0])).filter((file) => file !== "")).slice(0, 12);
  const setupRequired = /no test files found|missing script|command not found|not found|cannot find module|enoent|npm error missing script/i.test(raw);
  const likelyRootCause = setupRequired ? "Project test setup is incomplete or dependencies are unavailable." : failures[0] ?? "Command failed without a focused diagnostic.";
  const suggestedNextAction = setupRequired ? "Install dependencies or configure the missing quality gate command before treating this gate as pass/fail." : "Fix the first reported failure, then rerun hf-verify.";
  return { ok: false, summary: [`${command ?? "Command"} ${status}.`, ...failures].join("\n"), failures, command, files, assertions, likelyRootCause, suggestedNextAction, setupRequired, truncated: (interesting.length > 0 ? interesting : lines).length > selected.length };
}


export async function hf_verify_project(options: VerifyProjectOptions): Promise<VerifyProjectResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const testMap = await ensureTestMap(root, repository);
  const state = await repository.readState();
  const tasks = await repository.readTasks();
  const gateConfig = await readGateConfig(root);
  const { gates, parsedFailures, logs } = await evaluateVerificationGates({
    root,
    state,
    tasks,
    testMap,
    gateConfig,
    ...(options.changedFiles === undefined ? {} : { changedFiles: options.changedFiles }),
    runTests: hf_run_tests,
    parseFailures: hf_parse_failures
  });

  const failedRequired = gates.filter((gate) => gate.status === "failed" && gate.required);
  const failedOptional = gates.filter((gate) => gate.status === "failed" && !gate.required);
  const notPassed = gates.filter((gate) => gate.status !== "passed");
  const failures = failedRequired.map((gate) => `${gate.id}: ${gate.details ?? "failed"}`);
  const warnings = [
    ...failedOptional,
    ...notPassed.filter((gate) => gate.status === "setup-required" || gate.status === "skipped")
  ].map((gate) => `${gate.id}: ${gate.details ?? gate.status}`);
  const blocking = gates.filter((gate) => gate.required && gate.status !== "passed");
  const report = QualityReportSchema.parse({
    version: CURRENT_SCHEMA_VERSION,
    overall: failures.length > 0 ? "failed" : warnings.length > 0 ? "warning" : "passed",
    gates,
    failures,
    warnings,
    recommendations: recommendationsFor(gates, parsedFailures),
    logs,
    generatedAt: new Date().toISOString()
  });
  const path = join(root, ".hyperflow", "quality-report.json");
  await atomicWriteJson(path, report);
  // The gate results are recorded; the phase is not. Reaching VERIFIED is a
  // kernel transition owned by /hf-verify, so calling this tool directly can
  // never move a project into VERIFIED around the kernel's preconditions.
  if (state !== null) {
    await repository.writeState({ ...state, updatedAt: new Date().toISOString(), gates: Object.fromEntries(gates.map((gate) => [gate.id, gate.status])) });
  }

  // Record this run's gate statuses where the workspace roll-up reads them,
  // then aggregate every registered repository into the primary repository.
  await writeEvaluatedGates(root, gates);
  const workspaceManifest = await readWorkspaceManifest(root).catch(() => null);
  const workspaceGates = workspaceManifest !== null && workspaceManifest.repositories.length > 1
    ? await collectWorkspaceGates(root)
    : null;

  return { ok: blocking.length === 0, path, report, parsedFailures, workspaceGates };
}

function stripRecommendations(selection: TestSelection): TestMap {
  return {
    version: selection.version,
    language: selection.language,
    framework: selection.framework,
    packageManager: selection.packageManager,
    unit: selection.unit,
    integration: selection.integration,
    bdd: selection.bdd,
    property: selection.property,
    fuzz: selection.fuzz,
    coverage: selection.coverage,
    lint: selection.lint,
    typecheck: selection.typecheck,
    commands: selection.commands,
    browser: selection.browser,
    missingDependencies: selection.missingDependencies
  };
}

async function writeQualityGates(root: string, selection: TestSelection): Promise<{ path: string; qualityGates: QualityGates }> {
  const path = join(root, ".hyperflow", "quality-gates.json");
  const commands: Partial<Record<GateId, string | null>> = {
    unitTestsPass: selection.unit,
    typecheckPasses: selection.typecheck,
    lintPasses: selection.lint,
    coverageMinimum: selection.coverage,
    bddPasses: selection.bdd
  };
  const qualityGates = QualityGatesSchema.parse({
    version: CURRENT_SCHEMA_VERSION,
    gates: [
      ...gateIds.map((id) => {
        const settings = defaultGateSettings[id];
        return {
          id,
          name: gateNames[id],
          status: "pending",
          command: commands[id] ?? null,
          required: settings.required,
          lastRunAt: null,
          details: null,
          threshold: settings.threshold,
          maximum: settings.maximum
        };
      }),
      {
        id: browserGateId,
        name: browserGateName,
        status: "pending",
        command: null,
        required: browserGateDefaults.required,
        lastRunAt: null,
        details: null,
        threshold: browserGateDefaults.threshold,
        maximum: browserGateDefaults.maximum
      }
    ]
  });
  await atomicWriteJson(path, qualityGates);
  return { path, qualityGates };
}

/**
 * Merges evaluated gate statuses into the existing configuration instead of
 * replacing it. Configured commands, thresholds, and entries the evaluator did
 * not reach are user configuration and survive the write.
 */
async function writeEvaluatedGates(root: string, gates: readonly QualityGate[]): Promise<void> {
  const path = join(root, ".hyperflow", "quality-gates.json");
  let existing: QualityGate[] = [];
  try {
    const parsed = QualityGatesSchema.safeParse(JSON.parse(await readFile(path, "utf8")) as unknown);
    if (parsed.success) existing = parsed.data.gates;
  } catch {
    // Missing or unreadable configuration: the evaluated gates are the file.
  }

  const evaluated = new Map(gates.map((gate) => [gate.id, gate]));
  const merged: QualityGate[] = existing.map((entry) => {
    const next = evaluated.get(entry.id);
    if (next === undefined) return entry;
    evaluated.delete(entry.id);
    return { ...entry, ...next, command: next.command ?? entry.command };
  });
  for (const next of evaluated.values()) merged.push(next);

  await atomicWriteJson(path, QualityGatesSchema.parse({ version: CURRENT_SCHEMA_VERSION, gates: merged }));
}

async function ensureTestMap(root: string, repository: ArtifactRepository): Promise<TestMap> {
  const existing = await repository.readTestMap();
  if (existing !== null) return existing;
  return (await hf_select_tests({ targetDir: root })).testMap;
}












/**
 * Extract a coverage percentage from common reporters: istanbul tables
 * ("All files | 70 | ..."), "Lines : 70%", and "coverage: 70%".
 */


async function auditDeployRun(root: string, command: string): Promise<void> {
  try {
    const repository = new ArtifactRepository(root);
    const state = await repository.readState();
    await repository.appendAuditEvent({
      id: `AUD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      runId: null,
      event: "deploy.refused",
      phase: state?.phase ?? "EMPTY",
      occurredAt: new Date().toISOString(),
      actor: "system",
      details: { tool: "hf_run_tests", command, outcome: "denied" }
    });
  } catch {
    // The refusal is the contract; an unwritable audit log must not hide it.
  }
}

async function writeRunLog(root: string, name: string, result: Omit<TestRunResult, "logPath">): Promise<string> {
  const directory = join(root, ".hyperflow", "verification");
  await mkdir(directory, { recursive: true });
  const path = join(directory, `${name}.log`);
  const content = [`$ ${result.command}`, `started: ${result.startedAt}`, `finished: ${result.finishedAt}`, `exit: ${String(result.exitCode ?? result.signal ?? "unknown")}`, "", "--- stdout ---", result.stdout, "", "--- stderr ---", result.stderr].join("\n");
  await atomicWriteFile(path, content);
  return path;
}

const gateRecommendations: Record<string, string> = {
  stackKnown: "Answer the stack questions (hf-init or hf-clarify) so the stack is known.",
  specsAtomic: "Fix the incomplete spec artifacts so each has acceptance criteria and resolvable references.",
  openQuestionsResolved: "Resolve or explicitly defer every open question (hf-clarify).",
  planApproved: "Record plan approval for the active plan before implementing.",
  tasksAtomic: "Give every task an acceptance criterion (done condition) and valid dependency ids.",
  testsExist: "Configure a test command or add test files, then regenerate the test map (hf-testmap).",
  unitTestsPass: "Fix the failing unit tests, then rerun hf-verify.",
  typecheckPasses: "Fix the type errors, then rerun hf-verify.",
  lintPasses: "Fix the lint errors, then rerun hf-verify.",
  coverageMinimum: "Raise coverage above the configured threshold or lower the threshold deliberately.",
  bddPasses: "Fix the failing BDD scenarios, then rerun hf-verify.",
  fuzzSmokePasses: "Run the fuzz smoke suite and fix the failing cases before verification.",
  ablationSensitive: "Strengthen the tests so a surviving mutant fails; rerun hf-run-ablation.",
  browserE2ePasses: "Configure a browser end-to-end suite (hf-testmap) or fix the failing browser run, then rerun hf-verify.",
  securityReviewPasses: "Address the blocking security findings, then rerun the security audit.",
  specDrift: "Map each drifting file or task to a spec-linked task, or remove the drift.",
  behaviorDriftForRefactor: "Record a refactor-behavior-change approval for the intended behavior change."
};

function recommendationsFor(gates: readonly QualityGate[], parsedFailures: readonly ParsedFailures[]): string[] {
  const recommendations: string[] = [];
  for (const gate of gates) {
    if (gate.status === "failed") {
      recommendations.push(gateRecommendations[gate.id] ?? `Investigate the failing ${gate.id} gate and rerun hf-verify.`);
    }
    if (gate.status === "setup-required") {
      recommendations.push(gateRecommendations[gate.id] ?? `Complete setup for the ${gate.id} gate and rerun hf-verify.`);
    }
  }
  for (const failure of parsedFailures) {
    if (failure.suggestedNextAction !== null) recommendations.push(failure.suggestedNextAction);
  }
  if (recommendations.length === 0) recommendations.push("All configured gates passed; proceed to review or ship workflow.");
  return unique(recommendations);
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

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "command";
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.trim() !== ""))];
}

