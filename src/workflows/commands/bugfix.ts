import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { ArtifactRepository, atomicWriteJson } from "../../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, type Task } from "../../core/schemas/index.js";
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

export interface BugfixCommandOptions {
  target: string;
  /** The reported defect. Required to start a bugfix; ignored when resuming one. */
  description?: string;
  /** Resume the bugfix recorded for this bug spec instead of starting a new one. */
  bugSpecId?: string;
  /** The regression test file. It must name the bug spec identifier. */
  regressionTest?: string;
  /** Overrides the test-map command used to run the regression test. */
  regressionCommand?: string;
  timeoutMs?: number;
  json?: boolean;
}

export interface BugfixBlocker {
  code: "BUG_SPEC_UNKNOWN" | "BUG_DESCRIPTION_REQUIRED" | "REGRESSION_TEST_TRACEABILITY_MISSING" | "TEST_COMMAND_REQUIRED" | "REGRESSION_NOT_REPRODUCED" | "REGRESSION_TEST_REQUIRED";
  message: string;
}

/**
 * `/hf-bugfix` — regression-first workflow.
 *
 * Starting a bugfix creates the bug spec, the fix task and the active
 * change-workflow record. Permission to edit application code is withheld —
 * by the plugin's tool guard, which reads that record — until a regression
 * test that names the bug spec has been run by this command and observed
 * failing. The observation is made here, from the test's exit status; a caller
 * cannot simply assert it.
 */
export async function runBugfixCommand(options: BugfixCommandOptions) {
  const root = rootOf(options.target);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  const now = new Date().toISOString();

  let record: ChangeWorkflowRecord;
  let task: Task;
  if (options.bugSpecId !== undefined) {
    const existing = await readChangeWorkflow(root);
    const existingTask = existing === null ? undefined : (await repository.readTasks())?.tasks.find((candidate) => candidate.id === existing.taskId);
    if (existing === null || existing.kind !== "bugfix" || existing.specId !== options.bugSpecId || existingTask === undefined) {
      return refusal("BUG_SPEC_UNKNOWN", `No active bugfix is recorded for ${options.bugSpecId}. Start one with /hf-bugfix <description>.`);
    }
    record = existing;
    task = existingTask;
  } else {
    const description = options.description?.trim() ?? "";
    if (description === "") return refusal("BUG_DESCRIPTION_REQUIRED", "Describe the reported defect to start a bugfix.");
    const started = await startBugfix(root, repository, state?.activePlanId ?? "PLAN-0001", description, now);
    record = started.record;
    task = started.task;
    await auditChangeWorkflow(repository, state, "bugfix.started", { specId: record.specId, taskId: record.taskId, description });
  }

  const bugSpecId = record.specId;
  const blockers: BugfixBlocker[] = [];
  let observation: TestObservation | null = record.observation;
  let observedFailing = record.preconditionSatisfied;
  const regressionTest = options.regressionTest?.trim() ?? record.tests[0];

  if (!observedFailing && options.regressionTest !== undefined && regressionTest !== undefined) {
    if (!regressionTest.includes(bugSpecId)) {
      blockers.push({ code: "REGRESSION_TEST_TRACEABILITY_MISSING", message: `The regression test ${regressionTest} must name ${bugSpecId} so the spec, the test and the fix task link to one identifier.` });
    } else {
      const command = await testCommandFor(root, [regressionTest], options.regressionCommand);
      if (command === null) {
        blockers.push({ code: "TEST_COMMAND_REQUIRED", message: "No test command is configured. Run /hf-testmap, or pass the command that runs the regression test." });
      } else {
        const observed = await observeTests(root, command, `regression-${bugSpecId}`, options.timeoutMs);
        observation = observed.observation;
        observedFailing = !observed.run.ok;
        if (!observedFailing) {
          blockers.push({ code: "REGRESSION_NOT_REPRODUCED", message: `The regression test for ${bugSpecId} passed against the unmodified code, so the reported behavior was not reproduced. Application-code edits stay withheld.` });
        }
      }
    }
  }
  if (!observedFailing && blockers.length === 0) {
    blockers.push({ code: "REGRESSION_TEST_REQUIRED", message: `Write a regression test naming ${bugSpecId} and run /hf-bugfix ${bugSpecId} <test-path> to observe it failing before editing application code.` });
  }

  const tests = regressionTest === undefined ? record.tests : [regressionTest];
  const precondition = `a regression test naming ${bugSpecId} observed failing against unmodified code (run /hf-bugfix ${bugSpecId} <test-path>)`;
  const grantedNow = observedFailing && !record.preconditionSatisfied;
  record = { ...record, tests, preconditionSatisfied: observedFailing, precondition, observation, updatedAt: now };
  await writeChangeWorkflow(root, record);

  if (regressionTest !== undefined) {
    task = (await updateTask(repository, task.id, {
      testRefs: [`regression: ${bugSpecId}`, regressionTest],
      expectedTests: [regressionTest],
      filesLikelyTouched: [...new Set([regressionTest, ...task.filesLikelyTouched.filter((file) => file !== "tests")])]
    })) ?? task;
  }

  const evidence = { bugSpecId, taskId: task.id, regressionTest: regressionTest ?? null, observedFailing, observation, recordedAt: now };
  await atomicWriteJson(record.evidencePath, { version: CURRENT_SCHEMA_VERSION, ...evidence });
  if (grantedNow) {
    await auditChangeWorkflow(repository, state, "bugfix.edit-permission-granted", { specId: bugSpecId, taskId: task.id, regressionTest, command: observation?.command ?? null, logPath: observation?.logPath ?? null });
  } else if (options.regressionTest !== undefined && !observedFailing) {
    await auditChangeWorkflow(repository, state, "bugfix.edit-permission-withheld", { specId: bugSpecId, taskId: task.id, blockers: blockers.map((blocker) => blocker.code) });
  }

  return {
    ok: true,
    command: "hf-bugfix" as const,
    bugSpec: { id: bugSpecId, path: join(root, ".hyperflow", "specs", `${bugSpecId}.md`) },
    task,
    regression: evidence,
    evidencePath: record.evidencePath,
    appCodeEditsAllowed: observedFailing,
    blockers,
    nextAction: observedFailing
      ? `Run hf-implement for ${task.id}.`
      : `Write tests/regression/${bugSpecId}.test.* and run /hf-bugfix ${bugSpecId} <test-path> to observe it fail.`
  };
}

function refusal(code: BugfixBlocker["code"], message: string) {
  return { ok: false, command: "hf-bugfix" as const, appCodeEditsAllowed: false, blockers: [{ code, message }] as BugfixBlocker[], nextAction: message };
}

async function startBugfix(root: string, repository: ArtifactRepository, planId: string, description: string, now: string): Promise<{ record: ChangeWorkflowRecord; task: Task }> {
  const bugSpecId = await nextBugSpecId(root);
  const title = `Bug: ${description.slice(0, 80)}`;

  await repository.writeSpec({
    frontmatter: {
      id: bugSpecId,
      title,
      type: "bugfix",
      status: "draft",
      source: null,
      related_questions: [],
      related_decisions: [],
      acceptance_criteria: [`The reported behavior "${description}" no longer reproduces.`],
      edge_cases: []
    },
    body: `# ${title}\n\n${description}\n`
  });

  const taskId = await repository.allocateId("task");
  const task: Task = {
    id: taskId,
    title,
    description,
    type: "implementation",
    priority: "high",
    status: "pending",
    planId,
    specIds: [bugSpecId],
    decisionIds: [],
    dependencies: [],
    expectedTests: [`regression: ${bugSpecId}`],
    risk: "high",
    parallelizable: false,
    acceptanceCriteria: [`Regression test ${bugSpecId} fails before the fix and passes after it.`],
    filesLikelyTouched: ["tests"],
    related_specs: [bugSpecId],
    related_decisions: [],
    depends_on: [],
    blocked_by: [],
    files: [],
    testRefs: [`regression: ${bugSpecId}`]
  };
  await appendTask(repository, task);

  const record: ChangeWorkflowRecord = {
    version: CURRENT_SCHEMA_VERSION,
    kind: "bugfix",
    specId: bugSpecId,
    taskId,
    description,
    tests: [],
    preconditionSatisfied: false,
    precondition: `a regression test naming ${bugSpecId} observed failing against unmodified code`,
    observation: null,
    evidencePath: join(root, ".hyperflow", "verification", `${bugSpecId}-regression.json`),
    startedAt: now,
    updatedAt: now
  };
  return { record, task };
}

async function nextBugSpecId(root: string): Promise<string> {
  const entries = await readdir(join(root, ".hyperflow", "specs")).catch(() => [] as string[]);
  const numbers = entries
    .map((entry) => /^SPEC-BUG-(\d{4})\.md$/.exec(entry)?.[1])
    .filter((value): value is string => value !== undefined)
    .map((value) => Number.parseInt(value, 10));
  return `SPEC-BUG-${String((numbers.length === 0 ? 0 : Math.max(...numbers)) + 1).padStart(4, "0")}`;
}
