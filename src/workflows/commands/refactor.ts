import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { ArtifactRepository, atomicWriteFile, atomicWriteJson } from "../../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, type Task } from "../../core/schemas/index.js";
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

  const sufficient = options.sufficient === true;
  const drift = await hf_detect_behavior_drift({ targetDir: root, ...(options.changedFiles === undefined ? {} : { changedFiles: options.changedFiles }) });
  const blockers = sufficient
    ? []
    : [{ code: "CHARACTERIZATION_REQUIRED", message: `Characterization tests for ${refactorSpecId} must exist and be judged sufficient before editing application code.` }];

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

  return {
    ok: true,
    command: "hf-refactor" as const,
    refactorSpec: { id: refactorSpecId, path: join(root, ".hyperflow", "specs", `${refactorSpecId}.md`) },
    task,
    characterizationTests,
    sufficient,
    drift: drift.report,
    evidencePath,
    evidenceJsonPath,
    appCodeEditsAllowed: sufficient,
    blockers,
    nextAction: sufficient ? `Run hf-implement for ${taskId}.` : `Write characterization tests for the target and rerun hf-refactor with sufficient: true.`
  };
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
