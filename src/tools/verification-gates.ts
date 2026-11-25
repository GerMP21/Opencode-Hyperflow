import { join, relative } from "node:path";

import { findRepositoryByName, loadWorkspace } from "../core/workspace.js";
import {
  QualityGateSchema,
  type GateId,
  type QualityGate,
  type State,
  type TasksFile,
  type TestMap
} from "../core/schemas/index.js";
import { hf_detect_behavior_drift, hf_detect_spec_drift } from "./drift.js";
import { hf_validate_specs } from "./prd.js";
import { hf_security_audit } from "./security.js";
import {
  browserGateId,
  commandLogNames,
  findTestFiles,
  gateDefaultsFor,
  gateNameFor,
  normalizeRelative,
  parseCoveragePercentage,
  readFrontmatterArtifacts,
  readJsonObject,
  taskAtomicityOffenders,
  writeGateEvidence,
  type AnyGateId,
  type GateConfig,
  type GateDraft
} from "./verification-support.js";
import type { ParsedFailures, TestRunResult } from "./test-run-types.js";

export interface VerificationGateContext {
  readonly root: string;
  readonly state: State | null;
  readonly tasks: TasksFile | null;
  readonly testMap: TestMap;
  readonly gateConfig: GateConfig;
  readonly changedFiles?: string[];
  readonly runTests: (options: { targetDir: string; command: string; logName?: string }) => Promise<TestRunResult>;
  readonly parseFailures: (result: Pick<TestRunResult, "ok" | "stdout" | "stderr" | "exitCode" | "signal" | "command"> | string) => ParsedFailures;
}

export interface VerificationGateResult {
  readonly gates: QualityGate[];
  readonly parsedFailures: ParsedFailures[];
  readonly logs: Record<string, string>;
}

/** Evaluates every quality gate from recorded state, artifacts, and commands. */
export async function evaluateVerificationGates(context: VerificationGateContext): Promise<VerificationGateResult> {
  const { root, state, tasks, testMap, gateConfig, changedFiles } = context;
  const hf_run_tests = context.runTests;
  const hf_parse_failures = context.parseFailures;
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
    const drift = await hf_detect_behavior_drift({ targetDir: root, ...(changedFiles === undefined ? {} : { changedFiles: changedFiles }) });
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
      const ownerName = testMap?.browserRepo ?? null;
      const runSuite = async (runDirectory: string): Promise<void> => {
        const run = await hf_run_tests({ targetDir: runDirectory, command, logName: "browser" });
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
        }, { id: browserGateId, status, command, repository: ownerName, exitCode: run.exitCode, stdout: run.stdout, stderr: run.stderr, durationMs: run.durationMs }, run.logPath ?? undefined);
      };

      if (ownerName === null) {
        await runSuite(root);
      } else {
        // A suite that names an owning repository must run there. Falling back
        // to the primary root would let the gate pass against another project.
        const workspace = await loadWorkspace(root).catch(() => null);
        const owner = workspace === null ? undefined : findRepositoryByName(workspace, ownerName);
        if (owner === undefined) {
          await recordGate({
            id: browserGateId,
            status: "failed",
            command,
            required: settings.required,
            lastRunAt: new Date().toISOString(),
            details: `Browser suite names repository ${ownerName}, which is not registered in the workspace manifest; the suite was not run.`,
            threshold: settings.threshold,
            maximum: settings.maximum,
            value: null,
            durationMs: Date.now() - started
          }, { id: browserGateId, status: "failed", code: "BROWSER_REPOSITORY_MISSING", command, repository: ownerName });
        } else {
          await runSuite(owner.absolutePath);
        }
      }
    }
  }

  return { gates, parsedFailures, logs };
}
