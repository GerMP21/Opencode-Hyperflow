import { spawn } from "node:child_process";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

import { detectProjectConventions } from "../adapters/project-conventions.js";
import { detectStack } from "../adapters/stack-detection.js";
import { selectTests, type TestSelection } from "../adapters/test-selection.js";
import { ArtifactRepository, atomicWriteFile, atomicWriteJson } from "../core/artifacts/index.js";
import {
  CURRENT_SCHEMA_VERSION,
  QualityGatesSchema,
  QualityGateSchema,
  QualityReportSchema,
  defaultGateSettings,
  gateIds,
  gateNames,
  type GateDefaults,
  type GateId,
  type QualityGate,
  type QualityGates,
  type QualityReport,
  type Task,
  type TasksFile,
  type TestMap
} from "../core/schemas/index.js";
import { hf_detect_behavior_drift, hf_detect_spec_drift } from "./drift.js";
import { hf_validate_specs } from "./prd.js";
import { hf_security_audit } from "./security.js";

export interface RunTestsOptions {
  targetDir: string;
  command: string;
  timeoutMs?: number;
  logName?: string;
}

/** The test-map slots a command-running tool may name. */
export const CONFIGURED_TEST_KINDS = ["unit", "integration", "bdd", "property", "fuzz", "coverage", "lint", "typecheck", "browser"] as const;
export type ConfiguredTestKind = (typeof CONFIGURED_TEST_KINDS)[number];

export interface ConfiguredTestRunOptions {
  targetDir: string;
  kind: ConfiguredTestKind;
  /** Narrow a unit or integration run to the task's expected test files. */
  taskId?: string | null;
  timeoutMs?: number;
  logName?: string;
}

export interface ConfiguredTestRunResult {
  ok: boolean;
  kind: ConfiguredTestKind;
  command: string | null;
  result: TestRunResult | null;
  message: string;
  available: ConfiguredTestKind[];
}

/**
 * Runs a test kind the project configured, never an arbitrary command.
 *
 * This is the model-facing command runner: the tool registry points at it, so
 * the only command a model can execute through `hf_run_tests` is one the
 * project's test map already names. Internal callers keep the lower-level
 * `hf_run_tests`, which accepts the command the lifecycle generated.
 */
export async function hf_run_configured_tests(options: ConfiguredTestRunOptions): Promise<ConfiguredTestRunResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const testMap = await repository.readTestMap();
  if (testMap === null) {
    return { ok: false, kind: options.kind, command: null, result: null, message: "No test-map.json found. Run /hf-testmap first.", available: [] };
  }

  const available = CONFIGURED_TEST_KINDS.filter((kind) => {
    const value = testMap[kind] ?? null;
    return typeof value === "string" && value.trim() !== "";
  });
  if (!CONFIGURED_TEST_KINDS.includes(options.kind)) {
    return { ok: false, kind: options.kind, command: null, result: null, message: `Unknown test kind "${options.kind}".`, available };
  }

  const configured = testMap[options.kind];
  if (typeof configured !== "string" || configured.trim() === "") {
    return {
      ok: false,
      kind: options.kind,
      command: null,
      result: null,
      message: `No ${options.kind} command is configured in .hyperflow/test-map.json. Available kinds: ${available.join(", ") || "none"}.`,
      available
    };
  }

  let command = configured;
  if (options.taskId !== undefined && options.taskId !== null && (options.kind === "unit" || options.kind === "integration")) {
    const targeted = await hf_generate_test_command({ targetDir: root, taskId: options.taskId });
    if (targeted.ok && targeted.command !== null) command = targeted.command;
  }

  const result = await hf_run_tests({
    targetDir: root,
    command,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.logName === undefined ? {} : { logName: options.logName })
  });
  return { ok: result.ok, kind: options.kind, command, result, message: `${options.kind} command ${result.ok ? "passed" : "failed"}: ${command}`, available };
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
  /** Behavior-affecting files to judge for the refactor drift gate (defaults to git diff). */
  changedFiles?: string[];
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

interface GateConfigEntry {
  required?: boolean;
  threshold?: number | null;
  maximum?: number | null;
  command?: string | null;
}

/**
 * The browser gate is additive and optional. It is not part of the sixteen
 * schema gate ids yet, so it is assembled locally here and read by id from
 * quality-gates.json.
 */
const browserGateId = "browserE2ePasses" as const;
type BrowserGateId = typeof browserGateId;
type AnyGateId = GateId | BrowserGateId;

const browserGateName = "Browser e2e passes";
const browserGateDefaults: GateDefaults = { required: false, threshold: null, maximum: null };

type GateConfig = Map<string, GateConfigEntry>;

interface GateDraft {
  id: AnyGateId;
  status: QualityGate["status"];
  command: string | null;
  required: boolean;
  lastRunAt: string;
  details: string;
  threshold: number | null;
  maximum: number | null;
  value: number | null;
  durationMs: number;
}

const legacyGateAliases: Record<string, GateId> = {
  typecheck: "typecheckPasses",
  lint: "lintPasses",
  unit: "unitTestsPass",
  coverage: "coverageMinimum",
  bdd: "bddPasses"
};

const commandLogNames: Partial<Record<GateId, string>> = {
  unitTestsPass: "unit",
  typecheckPasses: "typecheck",
  lintPasses: "lint",
  coverageMinimum: "coverage",
  bddPasses: "bdd"
};

export async function hf_verify_project(options: VerifyProjectOptions): Promise<VerifyProjectResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const testMap = await ensureTestMap(root, repository);
  const state = await repository.readState();
  const tasks = await repository.readTasks();
  const gateConfig = await readGateConfig(root);
  const parsedFailures: ParsedFailures[] = [];
  const gates: QualityGate[] = [];
  const logs: Record<string, string> = {};

  const recordGate = async (draft: GateDraft, payload: unknown, evidenceOverride?: string): Promise<void> => {
    const evidencePath = evidenceOverride ?? await writeGateEvidence(root, draft.id, payload);
    const relativeEvidence = normalizeRelative(relative(root, evidencePath));
    logs[draft.id] = relativeEvidence;
    const gate = QualityGateSchema.parse({
      id: draft.id,
      name: gateNameFor(draft.id),
      status: draft.status,
      command: draft.command,
      required: draft.required,
      lastRunAt: draft.lastRunAt,
      details: draft.details,
      threshold: draft.threshold,
      maximum: draft.maximum,
      value: draft.value,
      evidence: relativeEvidence,
      durationMs: draft.durationMs
    });
    gates.push(gate);
  };

  const settingsFor = (id: AnyGateId): { required: boolean; threshold: number | null; maximum: number | null } => {
    const entry = gateConfig.get(id);
    const defaults = gateDefaultsFor(id);
    return {
      required: typeof entry?.required === "boolean" ? entry.required : defaults.required,
      threshold: typeof entry?.threshold === "number" ? entry.threshold : defaults.threshold,
      maximum: typeof entry?.maximum === "number" ? entry.maximum : defaults.maximum
    };
  };

  const commandFor = (id: AnyGateId, fallback: string | null): string | null => {
    const configured = gateConfig.get(id)?.command;
    return typeof configured === "string" && configured.trim() !== "" ? configured : fallback;
  };

  const evaluateCommandGate = async (id: GateId, fallbackCommand: string | null): Promise<void> => {
    const started = Date.now();
    const settings = settingsFor(id);
    const command = commandFor(id, fallbackCommand);
    const logName = commandLogNames[id] ?? id;
    if (command === null) {
      await recordGate({
        id,
        status: "setup-required",
        command: null,
        required: settings.required,
        lastRunAt: new Date().toISOString(),
        details: `Setup required: no command is configured for ${id} in .hyperflow/test-map.json or quality-gates.json.`,
        threshold: settings.threshold,
        maximum: settings.maximum,
        value: null,
        durationMs: Date.now() - started
      }, { id, status: "setup-required", command: null });
      return;
    }
    const run = await hf_run_tests({ targetDir: root, command, logName });
    const evidencePath = run.logPath ?? undefined;
    if (!run.ok) parsedFailures.push(hf_parse_failures(run));
    const parsed = run.ok ? null : hf_parse_failures(run);
    const status: QualityGate["status"] = run.ok ? "passed" : parsed?.setupRequired === true ? "setup-required" : "failed";
    if (id === "coverageMinimum") {
      await evaluateCoverageGate(started, run, command, settings);
      return;
    }
    await recordGate({
      id,
      status,
      command,
      required: settings.required,
      lastRunAt: run.finishedAt,
      details: run.ok
        ? `Passed in ${String(run.durationMs)}ms.`
        : `${parsed?.likelyRootCause ?? "Command failed."}`,
      threshold: settings.threshold,
      maximum: settings.maximum,
      value: null,
      durationMs: Date.now() - started
    }, { id, status, command, exitCode: run.exitCode, durationMs: run.durationMs }, evidencePath);
  };

  const evaluateCoverageGate = async (started: number, run: Awaited<ReturnType<typeof hf_run_tests>>, command: string, settings: { required: boolean; threshold: number | null; maximum: number | null }): Promise<void> => {
    const raw = `${run.stdout}\n${run.stderr}`;
    const measured = parseCoveragePercentage(raw);
    const threshold = settings.threshold ?? 80;
    const parsed = hf_parse_failures(run);
    const status: QualityGate["status"] = measured === null
      ? parsed.setupRequired ? "setup-required" : "failed"
      : measured >= threshold ? "passed" : "failed";
    const details = measured === null
      ? `Coverage command completed but no percentage could be parsed from its output; the gate cannot pass. Raw output preserved.${parsed.setupRequired ? " Setup required: the coverage tool is not available." : ""}`
      : `Measured coverage ${String(measured)}% against threshold ${String(threshold)}%.`;
    await recordGate({
      id: "coverageMinimum",
      status,
      command,
      required: settings.required,
      lastRunAt: run.finishedAt,
      details,
      threshold,
      maximum: settings.maximum,
      value: measured,
      durationMs: Date.now() - started
    }, { id: "coverageMinimum", status, command, measured, threshold, rawOutput: raw.slice(-20_000) }, run.logPath ?? undefined);
  };

  const evaluateArtifactGate = async (id: GateId, status: QualityGate["status"], details: string, value: number | null, payload: unknown, evidencePath?: string, startedAt?: number): Promise<void> => {
    const settings = settingsFor(id);
    await recordGate({
      id,
      status,
      command: null,
      required: settings.required,
      lastRunAt: new Date().toISOString(),
      details,
      threshold: settings.threshold,
      maximum: settings.maximum,
      value,
      durationMs: startedAt === undefined ? 0 : Date.now() - startedAt
    }, payload, evidencePath);
  };

  // 1. stackKnown — authoritative state, not package.json presence.
  {
    const started = Date.now();
    if (state === null) {
      await evaluateArtifactGate("stackKnown", "setup-required", "Setup required: .hyperflow/state.json is missing. Run hf-init.", null, { id: "stackKnown" }, undefined, started);
    } else if (state.project.stackStatus === "unknown") {
      await evaluateArtifactGate("stackKnown", "failed", "Project stack is unknown; answer the stack questions before verification.", 0, { id: "stackKnown", stackStatus: state.project.stackStatus }, undefined, started);
    } else {
      await evaluateArtifactGate("stackKnown", "passed", `Stack is ${state.project.stackStatus} (${state.project.languages.join(", ") || "no languages recorded"}).`, 1, { id: "stackKnown", stackStatus: state.project.stackStatus, languages: state.project.languages }, undefined, started);
    }
  }

  // 2. specsAtomic — from the real specification validator.
  {
    const started = Date.now();
    const validation = await hf_validate_specs({ targetDir: root });
    const settings = settingsFor("specsAtomic");
    const status: QualityGate["status"] = validation.specCount === 0 ? "setup-required" : validation.ok ? "passed" : "failed";
    const details = validation.specCount === 0
      ? "Setup required: no atomic specs found in .hyperflow/specs."
      : validation.ok
        ? `${String(validation.specCount)} spec artifact(s) validated${validation.warnings.length > 0 ? ` (${validation.warnings.join("; ")})` : ""}.`
        : validation.errors.join("; ");
    await recordGate({
      id: "specsAtomic",
      status,
      command: null,
      required: settings.required,
      lastRunAt: new Date().toISOString(),
      details,
      threshold: settings.threshold,
      maximum: settings.maximum,
      value: validation.specCount,
      durationMs: Date.now() - started
    }, validation);
  }

  // 3. openQuestionsResolved — from question records and their status.
  {
    const started = Date.now();
    const questions = await readFrontmatterArtifacts(root, "questions");
    const unresolved = questions.filter((question) => question.frontmatter.status !== "resolved" && question.frontmatter.status !== "deferred");
    const settings = settingsFor("openQuestionsResolved");
    const status: QualityGate["status"] = unresolved.length > 0 ? "failed" : "passed";
    const details = unresolved.length > 0
      ? `Unresolved question(s): ${unresolved.map((question) => question.frontmatter.id ?? question.file).join(", ")}.`
      : questions.length === 0 ? "No open questions are recorded." : `All ${String(questions.length)} question(s) are resolved or deferred.`;
    await recordGate({
      id: "openQuestionsResolved",
      status,
      command: null,
      required: settings.required,
      lastRunAt: new Date().toISOString(),
      details,
      threshold: settings.threshold,
      maximum: settings.maximum,
      value: unresolved.length,
      durationMs: Date.now() - started
    }, { id: "openQuestionsResolved", unresolved: unresolved.map((question) => question.frontmatter.id ?? question.file), questions: questions.map((question) => ({ id: question.frontmatter.id ?? question.file, status: question.frontmatter.status ?? "unreadable" })) });
  }

  // 4. planApproved — from the recorded approval, never from plan file existence.
  {
    const started = Date.now();
    const settings = settingsFor("planApproved");
    const recordedApproval = state?.approvals.records.some((record) => record.kind === "plan" && record.status === "approved") ?? false;
    const approved = state?.approvals.planApproved === true || recordedApproval;
    const status: QualityGate["status"] = state === null ? "setup-required" : approved ? "passed" : "failed";
    const details = state === null
      ? "Setup required: .hyperflow/state.json is missing, so no plan approval is recorded."
      : approved
        ? `Plan approval is recorded${state.activePlanId === null ? "" : ` for ${state.activePlanId}`}.`
        : `Missing recorded plan approval${state.activePlanId === null ? "" : ` for active plan ${state.activePlanId}`}; approve the plan before implementation.`;
    await recordGate({
      id: "planApproved",
      status,
      command: null,
      required: settings.required,
      lastRunAt: new Date().toISOString(),
      details,
      threshold: settings.threshold,
      maximum: settings.maximum,
      value: approved ? 1 : 0,
      durationMs: Date.now() - started
    }, { id: "planApproved", approved, activePlanId: state?.activePlanId ?? null, approvals: state?.approvals ?? null });
  }

  // 5. tasksAtomic — validate task records (done condition + dependency integrity).
  {
    const started = Date.now();
    const settings = settingsFor("tasksAtomic");
    const offenders = tasks === null ? [] : taskAtomicityOffenders(tasks);
    const status: QualityGate["status"] = tasks === null || tasks.tasks.length === 0 ? "setup-required" : offenders.length > 0 ? "failed" : "passed";
    const details = tasks === null
      ? "Setup required: no .hyperflow/tasks.json found. Run hf-tasks."
      : tasks.tasks.length === 0
        ? "Setup required: .hyperflow/tasks.json contains no tasks."
        : offenders.length > 0
          ? `Offending task(s): ${offenders.join("; ")}.`
          : `All ${String(tasks.tasks.length)} task record(s) carry a done condition and valid dependency information.`;
    await recordGate({
      id: "tasksAtomic",
      status,
      command: null,
      required: settings.required,
      lastRunAt: new Date().toISOString(),
      details,
      threshold: settings.threshold,
      maximum: settings.maximum,
      value: tasks?.tasks.length ?? 0,
      durationMs: Date.now() - started
    }, { id: "tasksAtomic", taskCount: tasks?.tasks.length ?? 0, offenders });
  }

  // 6. testsExist — from the test map and the test files it describes.
  {
    const started = Date.now();
    const settings = settingsFor("testsExist");
    const configuredCommands = testMap === null ? [] : [testMap.unit, testMap.integration, testMap.bdd].filter((command): command is string => command !== null);
    const testFiles = await findTestFiles(root);
    const total = configuredCommands.length + testFiles.length;
    const status: QualityGate["status"] = testMap === null && testFiles.length === 0 ? "setup-required" : total > 0 ? "passed" : "failed";
    const details = status === "setup-required"
      ? "Setup required: no test-map.json and no test files were found."
      : total > 0
        ? `${String(configuredCommands.length)} configured test command(s) and ${String(testFiles.length)} test file(s) found.`
        : "No test commands are configured and no test files were found.";
    await recordGate({
      id: "testsExist",
      status,
      command: null,
      required: settings.required,
      lastRunAt: new Date().toISOString(),
      details,
      threshold: settings.threshold,
      maximum: settings.maximum,
      value: total,
      durationMs: Date.now() - started
    }, { id: "testsExist", configuredCommands, testFiles });
  }

  // 7-11. Command-backed gates.
  await evaluateCommandGate("unitTestsPass", testMap?.unit ?? null);
  await evaluateCommandGate("typecheckPasses", testMap?.typecheck ?? null);
  await evaluateCommandGate("lintPasses", testMap?.lint ?? null);
  await evaluateCommandGate("coverageMinimum", testMap?.coverage ?? null);
  await evaluateCommandGate("bddPasses", testMap?.bdd ?? null);

  // 12. fuzzSmokePasses — from the recorded fuzz run artifact.
  {
    const started = Date.now();
    const artifactPath = join(root, ".hyperflow", "fuzz", "latest.json");
    const fuzz = await readJsonObject(artifactPath);
    const recorded = typeof fuzz?.status === "string" ? fuzz.status : null;
    const status: QualityGate["status"] = fuzz === null
      ? "setup-required"
      : recorded === "passed" ? "passed" : recorded === "setup-required" ? "setup-required" : "failed";
    const details = fuzz === null
      ? "Setup required: no fuzz run has been recorded. Run hf-run-fuzz before verification."
      : `Last fuzz run status: ${recorded ?? "unknown"}${typeof fuzz.mode === "string" ? ` (mode ${fuzz.mode}` : " ("}${typeof fuzz.runs === "number" ? `, ${String(fuzz.runs)} runs` : ""}${typeof fuzz.seed === "number" ? `, seed ${String(fuzz.seed)}` : ""}).`;
    await evaluateArtifactGate("fuzzSmokePasses", status, details, typeof fuzz?.runs === "number" ? fuzz.runs : null, { id: "fuzzSmokePasses", artifact: fuzz, artifactPath: normalizeRelative(relative(root, artifactPath)) }, undefined, started);
  }

  // 13. ablationSensitive — weak mutants fail the gate.
  {
    const started = Date.now();
    const artifactPath = join(root, ".hyperflow", "ablation", "latest.json");
    const ablation = await readJsonObject(artifactPath);
    const recorded = typeof ablation?.status === "string" ? ablation.status : null;
    const status: QualityGate["status"] = ablation === null
      ? "setup-required"
      : recorded === "sensitive" ? "passed" : recorded === "setup-required" ? "setup-required" : "failed";
    const details = ablation === null
      ? "Setup required: no ablation run has been recorded. Run hf-run-ablation before verification."
      : recorded === "weak"
        ? "Ablation run is weak: the mutant survived, so tests do not cover the ablated behaviour."
        : `Last ablation run status: ${recorded ?? "unknown"}.`;
    await evaluateArtifactGate("ablationSensitive", status, details, recorded === "weak" ? 1 : recorded === "sensitive" ? 0 : null, { id: "ablationSensitive", artifact: ablation, artifactPath: normalizeRelative(relative(root, artifactPath)) }, undefined, started);
  }

  // 14. securityReviewPasses — run the read-only audit and judge its artifact.
  {
    const started = Date.now();
    const audit = await hf_security_audit({ targetDir: root });
    const failingFindings = audit.audit.findings.filter((finding) => finding.severity === "fail");
    const status: QualityGate["status"] = audit.audit.status === "failed" ? "failed" : "passed";
    const details = audit.audit.status === "failed"
      ? `Security review failed: ${failingFindings.map((finding) => `${finding.path} (${finding.message})`).join("; ")}.`
      : audit.audit.status === "skipped"
        ? "No security-sensitive paths were detected; the read-only audit recorded no findings."
        : `${String(audit.audit.reviewedPaths.length)} security-sensitive path(s) reviewed with no blocking finding.`;
    await evaluateArtifactGate("securityReviewPasses", status, details, failingFindings.length, { id: "securityReviewPasses", audit: audit.audit, auditPath: normalizeRelative(relative(root, audit.path)) }, undefined, started);
  }

  // 15. specDrift — drift above the configured maximum fails.
  {
    const started = Date.now();
    const drift = await hf_detect_spec_drift({ targetDir: root });
    const settings = settingsFor("specDrift");
    const maximum = settings.maximum ?? 0;
    const items = [
      ...drift.report.unmappedImplementation.map((item) => item.path),
      ...drift.report.unmappedTests.map((item) => item.path),
      ...drift.report.unmappedContracts.map((item) => item.path),
      ...drift.report.tasksWithoutSpecs.map((task) => task)
    ];
    const status: QualityGate["status"] = items.length > maximum ? "failed" : "passed";
    const details = items.length > maximum
      ? `Spec drift ${String(items.length)} exceeds maximum ${String(maximum)}: ${items.slice(0, 8).join(", ")}${items.length > 8 ? ", ..." : ""}.`
      : `Spec drift ${String(items.length)} is within maximum ${String(maximum)}.`;
    await evaluateArtifactGate("specDrift", status, details, items.length, { id: "specDrift", maximum, items, report: drift.report, reportPath: normalizeRelative(relative(root, drift.path)) }, undefined, started);
  }

  // 16. behaviorDriftForRefactor — only UNAPPROVED drift above the maximum fails.
  {
    const started = Date.now();
    const drift = await hf_detect_behavior_drift({ targetDir: root, ...(options.changedFiles === undefined ? {} : { changedFiles: options.changedFiles }) });
    const settings = settingsFor("behaviorDriftForRefactor");
    const maximum = settings.maximum ?? 0;
    const unapproved = drift.report.unapprovedChanges.map((item) => item.path);
    const approved = drift.report.approvedChanges;
    const status: QualityGate["status"] = unapproved.length > maximum ? "failed" : "passed";
    const details = unapproved.length > maximum
      ? `Unapproved behavior drift ${String(unapproved.length)} exceeds maximum ${String(maximum)}: ${unapproved.join(", ")}.`
      : approved.length > 0
        ? `No unapproved behavior drift; ${String(approved.length)} change(s) are covered by an approval: ${approved.join(", ")}.`
        : `No behavior drift detected (maximum ${String(maximum)}).`;
    await evaluateArtifactGate("behaviorDriftForRefactor", status, details, unapproved.length, { id: "behaviorDriftForRefactor", maximum, unapproved, approved, report: drift.report, reportPath: normalizeRelative(relative(root, drift.path)) }, undefined, started);
  }

  // 17. browserE2ePasses — optional browser end-to-end gate (additive).
  // Evaluated when the test map declares a browser command or when the gate is
  // present in quality-gates.json. A project with no browser stack and no
  // declared gate keeps the original sixteen-gate report.
  if (gateConfig.has(browserGateId) || (testMap?.browser ?? null) !== null) {
    const started = Date.now();
    const settings = settingsFor(browserGateId);
    const command = commandFor(browserGateId, testMap?.browser ?? null);
    if (command === null) {
      await recordGate({
        id: browserGateId,
        status: "setup-required",
        command: null,
        required: settings.required,
        lastRunAt: new Date().toISOString(),
        details: "Setup required: no browser end-to-end suite is configured. Run hf-testmap to detect a framework; nothing is installed automatically.",
        threshold: settings.threshold,
        maximum: settings.maximum,
        value: null,
        durationMs: Date.now() - started
      }, { id: browserGateId, status: "setup-required", command: null });
    } else {
      const run = await hf_run_tests({ targetDir: root, command, logName: "browser" });
      if (!run.ok) parsedFailures.push(hf_parse_failures(run));
      // A configured suite that fails is a failure, never setup-required.
      const status: QualityGate["status"] = run.ok ? "passed" : "failed";
      await recordGate({
        id: browserGateId,
        status,
        command,
        required: settings.required,
        lastRunAt: run.finishedAt,
        details: run.ok
          ? `Browser end-to-end suite passed in ${String(run.durationMs)}ms.`
          : `Browser end-to-end suite failed (exit ${String(run.exitCode ?? run.signal ?? "unknown")}).`,
        threshold: settings.threshold,
        maximum: settings.maximum,
        value: run.exitCode,
        durationMs: Date.now() - started
      }, { id: browserGateId, status, command, exitCode: run.exitCode, stdout: run.stdout, stderr: run.stderr, durationMs: run.durationMs }, run.logPath ?? undefined);
    }
  }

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
  return { ok: blocking.length === 0, path, report, parsedFailures };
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

async function ensureTestMap(root: string, repository: ArtifactRepository): Promise<TestMap> {
  const existing = await repository.readTestMap();
  if (existing !== null) return existing;
  return (await hf_select_tests({ targetDir: root })).testMap;
}

async function readGateConfig(root: string): Promise<GateConfig> {
  const raw = await readFile(join(root, ".hyperflow", "quality-gates.json"), "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) return null;
    throw error;
  });
  const config: GateConfig = new Map();
  if (raw === null) return config;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return config;
  }
  if (typeof parsed !== "object" || parsed === null || !("gates" in parsed)) return config;
  const entries = (parsed as { gates: unknown }).gates;
  if (!Array.isArray(entries)) return config;
  for (const candidate of entries) {
    if (typeof candidate !== "object" || candidate === null) continue;
    const record = candidate as Record<string, unknown>;
    const rawId = typeof record.id === "string" ? record.id : null;
    if (rawId === null) continue;
    const id: string | undefined = isGateId(rawId) || rawId === browserGateId ? rawId : legacyGateAliases[rawId];
    if (id === undefined) continue;
    const entry: GateConfigEntry = {};
    if (typeof record.required === "boolean") entry.required = record.required;
    if (typeof record.threshold === "number") entry.threshold = record.threshold;
    if (typeof record.maximum === "number") entry.maximum = record.maximum;
    if (typeof record.command === "string" || record.command === null) entry.command = record.command;
    config.set(id, entry);
  }
  return config;
}

function isGateId(value: string): value is GateId {
  return (gateIds as readonly string[]).includes(value);
}

function gateNameFor(id: AnyGateId): string {
  return id === browserGateId ? browserGateName : gateNames[id];
}

function gateDefaultsFor(id: AnyGateId): GateDefaults {
  return id === browserGateId ? browserGateDefaults : defaultGateSettings[id];
}

async function writeGateEvidence(root: string, id: string, payload: unknown): Promise<string> {
  const directory = join(root, ".hyperflow", "verification");
  await mkdir(directory, { recursive: true });
  const path = join(directory, `${id}.json`);
  await atomicWriteJson(path, { gate: id, recordedAt: new Date().toISOString(), evidence: payload });
  return path;
}

async function readJsonObject(path: string): Promise<Record<string, unknown> | null> {
  const raw = await readFile(path, "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) return null;
    throw error;
  });
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

async function readFrontmatterArtifacts(root: string, directory: "questions"): Promise<Array<{ file: string; frontmatter: Record<string, unknown> }>> {
  const dir = join(root, ".hyperflow", directory);
  const entries = await readdir(dir).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  });
  const artifacts: Array<{ file: string; frontmatter: Record<string, unknown> }> = [];
  for (const entry of entries.filter((name) => name.endsWith(".md")).sort()) {
    const raw = await readFile(join(dir, entry), "utf8");
    artifacts.push({ file: entry.slice(0, -3), frontmatter: parseFrontmatter(raw) });
  }
  return artifacts;
}

function parseFrontmatter(markdown: string): Record<string, unknown> {
  if (!markdown.startsWith("---\n")) return {};
  const end = markdown.indexOf("\n---\n", 4);
  if (end === -1) return {};
  const frontmatter: Record<string, unknown> = {};
  for (const line of markdown.slice(4, end).split("\n")) {
    if (line.trim() === "") continue;
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    try {
      frontmatter[line.slice(0, separator).trim()] = JSON.parse(line.slice(separator + 1).trim()) as unknown;
    } catch {
      frontmatter[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
    }
  }
  return frontmatter;
}

function taskAtomicityOffenders(tasks: TasksFile): string[] {
  const known = new Set(tasks.tasks.map((task) => task.id));
  const offenders: string[] = [];
  for (const task of tasks.tasks) {
    if (task.acceptanceCriteria.length === 0) offenders.push(`${task.id} lacks a done condition (acceptance criteria)`);
    const missingDependencies = [...task.dependencies, ...task.depends_on].filter((dependency) => !known.has(dependency));
    if (missingDependencies.length > 0) offenders.push(`${task.id} references unknown dependenc${missingDependencies.length === 1 ? "y" : "ies"} ${[...new Set(missingDependencies)].join(", ")}`);
  }
  return offenders;
}

async function findTestFiles(root: string): Promise<string[]> {
  const directories = ["tests", "test", "spec", "__tests__"];
  const batches = await Promise.all(directories.map((directory) => walkTestFiles(join(root, directory), root)));
  return [...new Set(batches.flat())].sort();
}

async function walkTestFiles(directory: string, root: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  });
  const files: string[] = [];
  for (const entry of entries) {
    const absolute = join(directory, entry.name);
    if (entry.isDirectory() && entry.name !== "node_modules") files.push(...await walkTestFiles(absolute, root));
    if (entry.isFile() && /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(entry.name)) files.push(normalizeRelative(relative(root, absolute)));
  }
  return files;
}

/**
 * Extract a coverage percentage from common reporters: istanbul tables
 * ("All files | 70 | ..."), "Lines : 70%", and "coverage: 70%".
 */
export function parseCoveragePercentage(raw: string): number | null {
  const patterns: RegExp[] = [
    /all files[^\n]*?\|\s*([\d.]+)\s*\|/i,
    /(?:lines|statements|branches|functions)\s*[:|]\s*([\d.]+)\s*%/i,
    /coverage[^\n%]*?([\d.]+)\s*%/i,
    /([\d.]+)\s*%\s*(?:coverage|lines|statements)/i,
    /([\d.]+)\s*%/
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(raw);
    if (match === null) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 100) return value;
  }
  return null;
}

function normalizeRelative(value: string): string {
  return value.replace(/\\/g, "/");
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

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
