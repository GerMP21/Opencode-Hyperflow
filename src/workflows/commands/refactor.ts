import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { ArtifactRepository, atomicWriteFile, atomicWriteJson } from "../../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, type Task } from "../../core/schemas/index.js";
import { hf_has_approval } from "../../tools/approvals.js";
import { hf_detect_behavior_drift } from "../../tools/drift.js";
import { rootOf } from "./shared.js";

export interface RefactorCommandOptions {
  target: string;
  goal: string;
  characterizationTests?: string[];
  sufficient?: boolean;
  changedFiles?: string[];
  json?: boolean;
}

/**
 * `/hf-refactor` — characterization-first workflow.
 *
 * It records the refactor spec and task, assesses characterization tests, and
 * withholds permission to edit application code until those tests exist and
 * are judged sufficient. It always emits behaviour-drift evidence.
 */
export async function runRefactorCommand(options: RefactorCommandOptions) {
  const root = rootOf(options.target);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  const refactorSpecId = await nextRefactorSpecId(root);
  const title = `Refactor: ${options.goal.trim().slice(0, 80)}`;
  const characterizationTests = options.characterizationTests ?? [];

  await repository.writeSpec({
    frontmatter: {
      id: refactorSpecId,
      title,
      type: "refactor",
      status: "draft",
      source: null,
      related_questions: [],
      related_decisions: [],
      acceptance_criteria: [`Behavior of the refactored area is unchanged: ${options.goal.trim()}`],
      edge_cases: []
    },
    body: `# ${title}\n\n${options.goal.trim()}\n`
  });

  const taskId = await repository.allocateId("task");
  const task: Task = {
    id: taskId,
    title,
    description: options.goal.trim(),
    type: "implementation",
    priority: "medium",
    status: "pending",
    planId: state?.activePlanId ?? "PLAN-0001",
    specIds: [refactorSpecId],
    decisionIds: [],
    dependencies: [],
    expectedTests: characterizationTests.length === 0 ? [`characterization: ${refactorSpecId}`] : characterizationTests,
    risk: "medium",
    parallelizable: false,
    acceptanceCriteria: [`Characterization tests for ${refactorSpecId} pass before and after the refactor.`],
    filesLikelyTouched: ["src"],
    related_specs: [refactorSpecId],
    related_decisions: [],
    depends_on: [],
    blocked_by: [],
    files: [],
    testRefs: characterizationTests
  };
  await appendTask(repository, task);

  // The gate needs characterization tests to exist AND be judged sufficient.
  // A bare `sufficient: true` with no tests is not evidence.
  const sufficient = options.sufficient === true && characterizationTests.length > 0;
  const drift = await hf_detect_behavior_drift({ targetDir: root, ...(options.changedFiles === undefined ? {} : { changedFiles: options.changedFiles }) });
  // Check coverage per behaviour, not just "any grant exists": an approval
  // that names a different path does not authorize this one.
  const observedBehaviorChanges = [
    ...new Set([...drift.report.approvedChanges, ...drift.report.unapprovedChanges.map((change) => change.path)])
  ];
  const approvedBehaviors: string[] = [];
  const unapprovedBehaviors: string[] = [];
  for (const behavior of observedBehaviorChanges) {
    const grant = await hf_has_approval({ targetDir: root, kind: "refactor-behavior-change", resource: behavior });
    (grant.allowed ? approvedBehaviors : unapprovedBehaviors).push(behavior);
  }
  const changesBehavior = approvedBehaviors.length > 0 || unapprovedBehaviors.length > 0;
  const driftStatus = unapprovedBehaviors.length > 0 ? "unapproved" : approvedBehaviors.length > 0 ? "approved" : "zero";

  const blockers: Array<{ code: string; message: string }> = [];
  if (!sufficient) {
    blockers.push({ code: "CHARACTERIZATION_REQUIRED", message: `Characterization tests for ${refactorSpecId} must exist and be judged sufficient before editing application code.` });
  }
  if (unapprovedBehaviors.length > 0) {
    blockers.push({
      code: "REFACTOR_DRIFT_UNAPPROVED",
      message: `Behavior drift is not covered by a refactor-behavior-change approval: ${unapprovedBehaviors.join(", ")}. Record an approval naming each changed behavior before the refactor can complete.`
    });
  }

  const appCodeEditsAllowed = sufficient && unapprovedBehaviors.length === 0;
  const activeChange = {
    mode: "refactor" as const,
    specId: refactorSpecId,
    taskId,
    precondition: {
      characterizationSufficient: sufficient,
      changesBehavior,
      approvedBehaviors,
      unapprovedBehaviors
    }
  };

  const evidence = {
    version: CURRENT_SCHEMA_VERSION,
    refactorSpecId,
    taskId,
    goal: options.goal.trim(),
    characterizationTests,
    sufficient,
    comparedBehaviors: characterizationTests,
    expectedDrift: 0,
    observedDrift: drift.report.changedFiles.length,
    approvedBehaviors,
    unapprovedBehaviors,
    driftStatus,
    appCodeEditsAllowed,
    driftPath: drift.path,
    recordedAt: new Date().toISOString()
  };
  const evidenceJsonPath = join(root, ".hyperflow", "verification", `${refactorSpecId}-refactor-evidence.json`);
  const evidencePath = join(root, ".hyperflow", "verification", `${refactorSpecId}-behaviour-drift.md`);
  await atomicWriteJson(evidenceJsonPath, evidence);
  await atomicWriteFile(
    evidencePath,
    [
      `# Behaviour drift — ${refactorSpecId}`,
      "",
      `Goal: ${options.goal.trim()}`,
      "",
      `Expected drift: 0`,
      `Observed drift: ${String(evidence.observedDrift)}`,
      `Drift status: ${driftStatus}`,
      "",
      "## Compared behaviors",
      "",
      ...(characterizationTests.length === 0 ? ["- No characterization tests were supplied."] : characterizationTests.map((test) => `- ${test}`)),
      "",
      "## Changes",
      "",
      ...(drift.report.changedFiles.length === 0 ? ["- No behavior-affecting changes were observed."] : drift.report.changedFiles.map((file) => `- ${file}`)),
      "",
      ...(approvedBehaviors.length === 0
        ? []
        : ["## Approved behaviors", "", "The drift is reported as approved rather than as zero:", "", ...approvedBehaviors.map((file) => `- ${file}`), ""]),
      ...(unapprovedBehaviors.length === 0
        ? []
        : ["## Unapproved behaviors", "", "Completion is blocked until a refactor-behavior-change approval names each behavior:", "", ...unapprovedBehaviors.map((file) => `- ${file}`), ""]),
      `Raw report: ${drift.path}`,
      ""
    ].join("\n")
  );

  // Record the active change so the guard enforces the characterization gate
  // and the behaviour-change approval. Re-read state because allocating the
  // task id has already advanced the artifact counters.
  const current = state === null ? null : await repository.readState();
  if (current !== null) {
    await repository.appendAuditEvent({
      id: auditId(),
      runId: null,
      event: "refactor.started",
      phase: current.phase,
      occurredAt: new Date().toISOString(),
      actor: "tool",
      details: { mode: "refactor", specId: refactorSpecId, taskId }
    });
    await repository.appendAuditEvent({
      id: auditId(),
      runId: null,
      event: appCodeEditsAllowed ? "refactor.permission.granted" : "refactor.permission.withheld",
      phase: current.phase,
      occurredAt: new Date().toISOString(),
      actor: "tool",
      details: {
        precondition: "characterizationSufficient",
        characterizationSufficient: sufficient,
        changesBehavior,
        driftStatus,
        approvedBehaviors,
        unapprovedBehaviors,
        blockers: blockers.map((blocker) => blocker.code)
      }
    });
    await repository.writeState({ ...current, updatedAt: new Date().toISOString(), activeChange });
  }

  return {
    ok: true,
    command: "hf-refactor" as const,
    refactorSpec: { id: refactorSpecId, path: join(root, ".hyperflow", "specs", `${refactorSpecId}.md`) },
    task,
    activeChange,
    characterizationTests,
    sufficient,
    drift: drift.report,
    driftStatus,
    approvedBehaviors,
    unapprovedBehaviors,
    evidencePath,
    evidenceJsonPath,
    appCodeEditsAllowed,
    completionAllowed: appCodeEditsAllowed,
    blockers,
    nextAction: appCodeEditsAllowed
      ? `Run hf-implement for ${taskId}.`
      : sufficient
        ? `Record a refactor-behavior-change approval naming ${unapprovedBehaviors.join(", ")} before completing the refactor.`
        : `Write characterization tests for the target and rerun hf-refactor with sufficient: true.`
  };
}

function auditId(): string {
  return `AUD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

async function appendTask(repository: ArtifactRepository, task: Task): Promise<void> {
  const tasks = await repository.readTasks();
  await repository.writeTasks({
    version: CURRENT_SCHEMA_VERSION,
    tasks: [...(tasks?.tasks ?? []), task],
    blocked: tasks?.blocked ?? [],
    completed: tasks?.completed ?? []
  });
}

async function nextRefactorSpecId(root: string): Promise<string> {
  const entries = await readdir(join(root, ".hyperflow", "specs")).catch(() => [] as string[]);
  const numbers = entries
    .map((entry) => /^SPEC-REFACTOR-(\d{4})\.md$/.exec(entry)?.[1])
    .filter((value): value is string => value !== undefined)
    .map((value) => Number.parseInt(value, 10));
  return `SPEC-REFACTOR-${String((numbers.length === 0 ? 0 : Math.max(...numbers)) + 1).padStart(4, "0")}`;
}
