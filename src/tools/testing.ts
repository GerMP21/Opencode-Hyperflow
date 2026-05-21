import { spawn } from "node:child_process";
import { mkdir, readdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

import { detectProjectConventions } from "../adapters/project-conventions.js";
import { detectStack } from "../adapters/stack-detection.js";
import { selectTests, type TestSelection } from "../adapters/test-selection.js";
import { ArtifactRepository, atomicWriteFile, atomicWriteJson } from "../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, QualityGatesSchema, QualityReportSchema, type QualityGate, type QualityGates, type QualityReport, type Task, type TestMap } from "../core/schemas/index.js";

export interface RunTestsOptions {
  targetDir: string;
  command: string;
  timeoutMs?: number;
  logName?: string;
}

export interface TestRunResult {
  ok: boolean;
  command: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  startedAt: string;
  finishedAt: string;
  logPath: string | null;
}

export interface ParsedFailures {
  ok: boolean;
  summary: string;
  failures: string[];
  command: string | null;
  files: string[];
  assertions: string[];
  likelyRootCause: string | null;
  suggestedNextAction: string | null;
  setupRequired: boolean;
  truncated: boolean;
}

export interface VerifyProjectOptions {
  targetDir: string;
}

export interface VerifyProjectResult {
  ok: boolean;
  path: string;
  report: QualityReport;
  parsedFailures: ParsedFailures[];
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
  const started = Date.now();
  const parts = splitCommand(options.command);
  if (parts.length === 0) throw new Error("Cannot run an empty test command.");
  const [executable, ...args] = parts;
  if (executable === undefined) throw new Error("Cannot run an empty test command.");

  return new Promise((resolveResult, reject) => {
    const child = spawn(executable, args, {
      cwd: root,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    });
    const timeout = setTimeout(() => child.kill("SIGTERM"), options.timeoutMs ?? 120_000);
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
  const artifactGates = await artifactValidationGates(root, repository);
  const commandGates = commandGateDefinitions(testMap);
  const parsedFailures: ParsedFailures[] = [];
  const gates: QualityGate[] = [...artifactGates];
  const logs: Record<string, string> = {};

  for (const gate of commandGates) {
    if (gate.command === null) {
      gates.push({ ...gate, status: "setup-required", lastRunAt: new Date().toISOString(), details: "No command is configured for this quality gate." });
      continue;
    }
    const run = await hf_run_tests({ targetDir: root, command: gate.command, logName: gate.id });
    if (run.logPath !== null) logs[gate.id] = relative(root, run.logPath);
    if (run.ok) {
      gates.push({ ...gate, status: "passed", lastRunAt: run.finishedAt, details: `Passed in ${String(run.durationMs)}ms. Evidence: ${run.logPath === null ? "not recorded" : relative(root, run.logPath)}` });
      continue;
    }
    const parsed = hf_parse_failures(run);
    parsedFailures.push(parsed);
    gates.push({ ...gate, status: parsed.setupRequired ? "setup-required" : "failed", lastRunAt: run.finishedAt, details: `${parsed.likelyRootCause ?? "Command failed."} Evidence: ${run.logPath === null ? "not recorded" : relative(root, run.logPath)}` });
  }

  const failures = gates.filter((gate) => gate.status === "failed").map((gate) => `${gate.id}: ${gate.details ?? "failed"}`);
  const warnings = gates.filter((gate) => gate.status === "setup-required" || gate.status === "skipped").map((gate) => `${gate.id}: ${gate.details ?? gate.status}`);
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
  const state = await repository.readState();
  if (state !== null) {
    await repository.writeState({ ...state, phase: failures.length > 0 ? "VERIFYING" : "VERIFIED", updatedAt: new Date().toISOString(), gates: Object.fromEntries(gates.map((gate) => [gate.id, gate.status])) });
  }
  return { ok: failures.length === 0, path, report, parsedFailures };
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
    missingDependencies: selection.missingDependencies
  };
}

async function writeQualityGates(root: string, selection: TestSelection): Promise<{ path: string; qualityGates: QualityGates }> {
  const path = join(root, ".hyperflow", "quality-gates.json");
  const qualityGates = QualityGatesSchema.parse({
    version: CURRENT_SCHEMA_VERSION,
    gates: [
      { id: "typecheck", name: "Type check", status: "pending", command: selection.typecheck, required: selection.typecheck !== null, lastRunAt: null, details: null },
      { id: "lint", name: "Lint", status: "pending", command: selection.lint, required: selection.lint !== null, lastRunAt: null, details: null },
      { id: "unit", name: "Unit tests", status: "pending", command: selection.unit, required: selection.unit !== null, lastRunAt: null, details: null },
      { id: "coverage", name: "Coverage", status: "pending", command: selection.coverage, required: false, lastRunAt: null, details: null }
    ]
  });
  await atomicWriteJson(path, qualityGates);
  return { path, qualityGates };
}

async function ensureTestMap(root: string, repository: ArtifactRepository): Promise<TestMap> {
  const existing = await repository.readTestMap();
  if (existing !== null) return existing;
  return (await hf_select_tests({ targetDir: root })).testMap;
}

function commandGateDefinitions(testMap: TestMap): QualityGate[] {
  return [
    { id: "lint", name: "Lint", status: "pending", command: testMap.lint, required: testMap.lint !== null, lastRunAt: null, details: null },
    { id: "typecheck", name: "Type check", status: "pending", command: testMap.typecheck, required: testMap.typecheck !== null, lastRunAt: null, details: null },
    { id: "unit", name: "Unit tests", status: "pending", command: testMap.unit, required: testMap.unit !== null, lastRunAt: null, details: null },
    { id: "integration", name: "Integration tests", status: "pending", command: testMap.integration, required: false, lastRunAt: null, details: null },
    { id: "bdd", name: "BDD tests", status: "pending", command: testMap.bdd, required: false, lastRunAt: null, details: null },
    { id: "coverage", name: "Coverage", status: "pending", command: testMap.coverage, required: false, lastRunAt: null, details: null },
    { id: "property", name: "Property/fuzz smoke", status: "pending", command: testMap.property ?? testMap.fuzz, required: false, lastRunAt: null, details: null }
  ];
}

async function artifactValidationGates(root: string, repository: ArtifactRepository): Promise<QualityGate[]> {
  const now = new Date().toISOString();
  const state = await repository.readState();
  const tasks = await repository.readTasks();
  const testMap = await repository.readTestMap();
  const specFiles = await markdownFiles(join(root, ".hyperflow", "specs"));
  const planFiles = await markdownFiles(join(root, ".hyperflow", "plans"));
  const gates: QualityGate[] = [];
  gates.push({ id: "specs", name: "Atomic specs", status: specFiles.length > 0 ? "passed" : "setup-required", command: null, required: true, lastRunAt: now, details: specFiles.length > 0 ? `Found ${String(specFiles.length)} spec artifact(s). Evidence: .hyperflow/specs/` : "No spec artifacts found. Run hf-load-prd or hf-spec." });
  gates.push({ id: "plans", name: "Active plan", status: state?.activePlanId !== null && state?.activePlanId !== undefined && planFiles.includes(`${state.activePlanId}.md`) ? "passed" : "setup-required", command: null, required: true, lastRunAt: now, details: state?.activePlanId === null || state?.activePlanId === undefined ? "No active plan is recorded." : `Active plan ${state.activePlanId}. Evidence: .hyperflow/plans/${state.activePlanId}.md` });
  gates.push({ id: "tasks", name: "Task graph", status: tasks === null ? "setup-required" : "passed", command: null, required: true, lastRunAt: now, details: tasks === null ? "No tasks.json found. Run hf-tasks." : `Found ${String(tasks.tasks.length)} task(s). Evidence: .hyperflow/tasks.json` });
  gates.push({ id: "test-map", name: "Test map", status: testMap === null ? "setup-required" : "passed", command: null, required: true, lastRunAt: now, details: testMap === null ? "No test-map.json found; generated during verification if stack detection succeeds." : "Evidence: .hyperflow/test-map.json" });
  return gates;
}

async function markdownFiles(directory: string): Promise<string[]> {
  return (await readdir(directory).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  })).filter((entry) => entry.endsWith(".md"));
}

async function writeRunLog(root: string, name: string, result: Omit<TestRunResult, "logPath">): Promise<string> {
  const directory = join(root, ".hyperflow", "verification");
  await mkdir(directory, { recursive: true });
  const path = join(directory, `${name}.log`);
  const content = [`$ ${result.command}`, `started: ${result.startedAt}`, `finished: ${result.finishedAt}`, `exit: ${String(result.exitCode ?? result.signal ?? "unknown")}`, "", "--- stdout ---", result.stdout, "", "--- stderr ---", result.stderr].join("\n");
  await atomicWriteFile(path, content);
  return path;
}

function recommendationsFor(gates: readonly QualityGate[], parsedFailures: readonly ParsedFailures[]): string[] {
  const recommendations: string[] = [];
  if (gates.some((gate) => gate.status === "setup-required")) recommendations.push("Complete setup-required gates before treating the project as ship-ready.");
  for (const failure of parsedFailures) {
    if (failure.suggestedNextAction !== null) recommendations.push(failure.suggestedNextAction);
  }
  if (recommendations.length === 0) recommendations.push("All configured MVP gates passed; proceed to review or ship workflow.");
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

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
