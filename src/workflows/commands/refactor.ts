import { access, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

import { ArtifactRepository, atomicWriteFile, atomicWriteJson } from "../../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, type Task } from "../../core/schemas/index.js";
import { hf_detect_behavior_drift } from "../../tools/drift.js";
import {
  appendTask,
  auditChangeWorkflow,
  observeTests,
  readChangeWorkflow,
  testCommandFor,
  updateTask,
  writeChangeWorkflow,
  type ChangeWorkflowRecord,
  type TestObservation
} from "../change-workflow.js";
import { rootOf } from "./shared.js";

export interface RefactorCommandOptions {
  target: string;
  /** The refactor goal. Required to start a refactor; ignored when resuming one. */
  goal?: string;
  /** Resume the refactor recorded for this refactor spec instead of starting a new one. */
  refactorSpecId?: string;
  /** Characterization test files that capture the current intended behavior. */
  characterizationTests?: string[];
  /** Overrides the test-map command used to run the characterization tests. */
  characterizationCommand?: string;
  /** Behavior-affecting files to judge for drift (defaults to the git diff). */
  changedFiles?: string[];
  timeoutMs?: number;
  json?: boolean;
}

export interface RefactorBlocker {
  code: "REFACTOR_SPEC_UNKNOWN" | "REFACTOR_GOAL_REQUIRED" | "CHARACTERIZATION_REQUIRED" | "CHARACTERIZATION_MISSING" | "TEST_COMMAND_REQUIRED" | "CHARACTERIZATION_FAILING";
  message: string;
}

export interface CharacterizationAssessment {
  tests: string[];
  missing: string[];
  observation: TestObservation | null;
  sufficient: boolean;
  reason: string;
}

/**
 * `/hf-refactor` — characterization-first workflow.
 *
 * Starting a refactor records the refactor spec, the task and the active
 * change-workflow record. Permission to edit application code is withheld —
 * by the plugin's tool guard, which reads that record — until characterization
 * tests are judged sufficient: they are named, every one exists, and they pass
 * against the current, unrefactored code (a characterization test describes
 * what the code does now, so it must be green before the refactor starts).
 * Every run emits behaviour-drift evidence.
 */
export async function runRefactorCommand(options: RefactorCommandOptions) {
  const root = rootOf(options.target);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  const now = new Date().toISOString();

  let record: ChangeWorkflowRecord;
  let task: Task;
  if (options.refactorSpecId !== undefined) {
    const existing = await readChangeWorkflow(root);
    const existingTask = existing === null ? undefined : (await repository.readTasks())?.tasks.find((candidate) => candidate.id === existing.taskId);
    if (existing === null || existing.kind !== "refactor" || existing.specId !== options.refactorSpecId || existingTask === undefined) {
      return refusal("REFACTOR_SPEC_UNKNOWN", `No active refactor is recorded for ${options.refactorSpecId}. Start one with /hf-refactor <goal>.`);
    }
    record = existing;
    task = existingTask;
  } else {
    const goal = options.goal?.trim() ?? "";
    if (goal === "") return refusal("REFACTOR_GOAL_REQUIRED", "State the refactor goal to start a refactor.");
    const started = await startRefactor(root, repository, state?.activePlanId ?? "PLAN-0001", goal, now);
    record = started.record;
    task = started.task;
    await auditChangeWorkflow(repository, state, "refactor.started", { specId: record.specId, taskId: record.taskId, goal });
  }

  const refactorSpecId = record.specId;
  const characterizationTests = options.characterizationTests ?? record.tests;
  const assessment = record.preconditionSatisfied && options.characterizationTests === undefined
    ? { tests: record.tests, missing: [], observation: record.observation, sufficient: true, reason: "Characterization tests were already judged sufficient." }
    : await assessCharacterization(root, characterizationTests, options.characterizationCommand, refactorSpecId, options.timeoutMs);
  const blockers = blockersFor(assessment, refactorSpecId);

  const precondition = `characterization tests for ${refactorSpecId} that exist and pass against the unrefactored code (run /hf-refactor ${refactorSpecId} <test-paths...>)`;
  const grantedNow = assessment.sufficient && !record.preconditionSatisfied;
  record = { ...record, tests: characterizationTests, preconditionSatisfied: assessment.sufficient, precondition, observation: assessment.observation, updatedAt: now };
  await writeChangeWorkflow(root, record);

  if (characterizationTests.length > 0) {
    task = (await updateTask(repository, task.id, { expectedTests: characterizationTests, testRefs: characterizationTests })) ?? task;
  }

  const drift = await hf_detect_behavior_drift({ targetDir: root, ...(options.changedFiles === undefined ? {} : { changedFiles: options.changedFiles }) });
  const evidence = {
    version: CURRENT_SCHEMA_VERSION,
    refactorSpecId,
    taskId: task.id,
    goal: record.description,
    characterizationTests,
    sufficient: assessment.sufficient,
    assessment: { missing: assessment.missing, reason: assessment.reason, observation: assessment.observation },
    comparedBehaviors: characterizationTests,
    expectedDrift: 0,
    observedDrift: drift.report.changedFiles.length,
    driftPath: drift.path,
    recordedAt: now
  };
  const evidenceJsonPath = join(root, ".hyperflow", "verification", `${refactorSpecId}-refactor-evidence.json`);
  const evidencePath = record.evidencePath;
  await atomicWriteJson(evidenceJsonPath, evidence);
  await atomicWriteFile(
    evidencePath,
    [
      `# Behaviour drift — ${refactorSpecId}`,
      "",
      `Goal: ${record.description}`,
      "",
      `Expected drift: 0`,
      `Observed drift: ${String(evidence.observedDrift)}`,
      "",
      "## Characterization",
      "",
      `Sufficient: ${assessment.sufficient ? "yes" : "no"} — ${assessment.reason}`,
      ...(assessment.observation === null ? [] : [`Command: ${assessment.observation.command} (exit ${String(assessment.observation.exitCode)})`]),
      "",
      "## Compared behaviors",
      "",
      ...(characterizationTests.length === 0 ? ["- No characterization tests were supplied."] : characterizationTests.map((test) => `- ${test}`)),
      "",
      "## Changes",
      "",
      ...(drift.report.changedFiles.length === 0 ? ["- No behavior-affecting changes were observed."] : drift.report.changedFiles.map((file) => `- ${file}`)),
      "",
      `Raw report: ${drift.path}`,
      ""
    ].join("\n")
  );

  if (grantedNow) {
    await auditChangeWorkflow(repository, state, "refactor.edit-permission-granted", { specId: refactorSpecId, taskId: task.id, characterizationTests, command: assessment.observation?.command ?? null });
  } else if (options.characterizationTests !== undefined && !assessment.sufficient) {
    await auditChangeWorkflow(repository, state, "refactor.edit-permission-withheld", { specId: refactorSpecId, taskId: task.id, blockers: blockers.map((blocker) => blocker.code) });
  }

  return {
    ok: true,
    command: "hf-refactor" as const,
    refactorSpec: { id: refactorSpecId, path: join(root, ".hyperflow", "specs", `${refactorSpecId}.md`) },
    task,
    characterizationTests,
    sufficient: assessment.sufficient,
    assessment,
    drift: drift.report,
    evidencePath,
    evidenceJsonPath,
    appCodeEditsAllowed: assessment.sufficient,
    blockers,
    nextAction: assessment.sufficient
      ? `Run hf-implement for ${task.id}.`
      : `Write characterization tests for the target and run /hf-refactor ${refactorSpecId} <test-paths...>.`
  };
}

/**
 * Characterization tests are judged sufficient when they are named, every one
 * exists, and running them against the current code passes.
 */
export async function assessCharacterization(root: string, tests: readonly string[], explicitCommand: string | undefined, specId: string, timeoutMs?: number): Promise<CharacterizationAssessment> {
  const listed = [...tests];
  if (listed.length === 0) return { tests: listed, missing: [], observation: null, sufficient: false, reason: "No characterization tests were named." };
  const missing: string[] = [];
  for (const test of listed) {
    const exists = await access(resolve(root, test)).then(() => true, () => false);
    if (!exists) missing.push(test);
  }
  if (missing.length > 0) return { tests: listed, missing, observation: null, sufficient: false, reason: `Characterization tests do not exist: ${missing.join(", ")}.` };
  const command = await testCommandFor(root, listed, explicitCommand);
  if (command === null) return { tests: listed, missing, observation: null, sufficient: false, reason: "No test command is configured to run the characterization tests." };
  const observed = await observeTests(root, command, `characterization-${specId}`, timeoutMs);
  return {
    tests: listed,
    missing,
    observation: observed.observation,
    sufficient: observed.run.ok,
    reason: observed.run.ok
      ? "Characterization tests exist and pass against the unrefactored code."
      : "Characterization tests fail against the unrefactored code, so they do not capture its current behavior."
  };
}

function blockersFor(assessment: CharacterizationAssessment, specId: string): RefactorBlocker[] {
  if (assessment.sufficient) return [];
  if (assessment.tests.length === 0) {
    return [{ code: "CHARACTERIZATION_REQUIRED", message: `Characterization tests for ${specId} must exist and be judged sufficient before editing application code.` }];
  }
  if (assessment.missing.length > 0) return [{ code: "CHARACTERIZATION_MISSING", message: assessment.reason }];
  if (assessment.observation === null) return [{ code: "TEST_COMMAND_REQUIRED", message: "No test command is configured. Run /hf-testmap, or pass the command that runs the characterization tests." }];
  return [{ code: "CHARACTERIZATION_FAILING", message: assessment.reason }];
}

function refusal(code: RefactorBlocker["code"], message: string) {
  return { ok: false, command: "hf-refactor" as const, appCodeEditsAllowed: false, blockers: [{ code, message }] as RefactorBlocker[], nextAction: message };
}

async function startRefactor(root: string, repository: ArtifactRepository, planId: string, goal: string, now: string): Promise<{ record: ChangeWorkflowRecord; task: Task }> {
  const refactorSpecId = await nextRefactorSpecId(root);
  const title = `Refactor: ${goal.slice(0, 80)}`;

  await repository.writeSpec({
    frontmatter: {
      id: refactorSpecId,
      title,
      type: "refactor",
      status: "draft",
      source: null,
      related_questions: [],
      related_decisions: [],
      acceptance_criteria: [`Behavior of the refactored area is unchanged: ${goal}`],
      edge_cases: []
    },
    body: `# ${title}\n\n${goal}\n`
  });

  const taskId = await repository.allocateId("task");
  const task: Task = {
    id: taskId,
    title,
    description: goal,
    type: "implementation",
    priority: "medium",
    status: "pending",
    planId,
    specIds: [refactorSpecId],
    decisionIds: [],
    dependencies: [],
    expectedTests: [`characterization: ${refactorSpecId}`],
    risk: "medium",
    parallelizable: false,
    acceptanceCriteria: [`Characterization tests for ${refactorSpecId} pass before and after the refactor.`],
    filesLikelyTouched: ["src"],
    related_specs: [refactorSpecId],
    related_decisions: [],
    depends_on: [],
    blocked_by: [],
    files: [],
    testRefs: []
  };
  await appendTask(repository, task);

  const record: ChangeWorkflowRecord = {
    version: CURRENT_SCHEMA_VERSION,
    kind: "refactor",
    specId: refactorSpecId,
    taskId,
    description: goal,
    tests: [],
    preconditionSatisfied: false,
    precondition: `characterization tests for ${refactorSpecId} that exist and pass against the unrefactored code`,
    observation: null,
    evidencePath: join(root, ".hyperflow", "verification", `${refactorSpecId}-behaviour-drift.md`),
    startedAt: now,
    updatedAt: now
  };
  return { record, task };
}

async function nextRefactorSpecId(root: string): Promise<string> {
  const entries = await readdir(join(root, ".hyperflow", "specs")).catch(() => [] as string[]);
  const numbers = entries
    .map((entry) => /^SPEC-REFACTOR-(\d{4})\.md$/.exec(entry)?.[1])
    .filter((value): value is string => value !== undefined)
    .map((value) => Number.parseInt(value, 10));
  return `SPEC-REFACTOR-${String((numbers.length === 0 ? 0 : Math.max(...numbers)) + 1).padStart(4, "0")}`;
}
