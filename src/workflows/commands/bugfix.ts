import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { ArtifactRepository, atomicWriteJson } from "../../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, type Task } from "../../core/schemas/index.js";
import { rootOf } from "./shared.js";

export interface BugfixCommandOptions {
  target: string;
  description: string;
  regressionTest?: string;
  regressionTestFailed?: boolean;
  json?: boolean;
}

/**
 * `/hf-bugfix` — regression-first workflow.
 *
 * It creates the bug spec and the fix task, but withholds permission to edit
 * application code until a regression test that names the bug spec has been
 * observed failing against the unmodified code.
 */
export async function runBugfixCommand(options: BugfixCommandOptions) {
  const root = rootOf(options.target);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  const bugSpecId = await nextBugSpecId(root);
  const title = `Bug: ${options.description.trim().slice(0, 80)}`;

  await repository.writeSpec({
    frontmatter: {
      id: bugSpecId,
      title,
      type: "bugfix",
      status: "draft",
      source: null,
      related_questions: [],
      related_decisions: [],
      acceptance_criteria: [`The reported behavior "${options.description.trim()}" no longer reproduces.`],
      edge_cases: []
    },
    body: `# ${title}\n\n${options.description.trim()}\n`
  });

  const taskId = await repository.allocateId("task");
  const task: Task = {
    id: taskId,
    title,
    description: options.description.trim(),
    type: "implementation",
    priority: "high",
    status: "pending",
    planId: state?.activePlanId ?? "PLAN-0001",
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

  const traceable = options.regressionTest === undefined || options.regressionTest.includes(bugSpecId);
  const observedFailing = options.regressionTest !== undefined && traceable && options.regressionTestFailed === true;
  const blockers = [];
  if (!traceable) blockers.push({ code: "REGRESSION_TEST_TRACEABILITY_MISSING", message: `The regression test must name ${bugSpecId}.` });
  if (!observedFailing) blockers.push({ code: "REGRESSION_TEST_REQUIRED", message: `Observe the ${bugSpecId} regression test failing against unmodified code before editing application code.` });

  const evidence = { bugSpecId, taskId, regressionTest: options.regressionTest ?? null, observedFailing, recordedAt: new Date().toISOString() };
  const evidencePath = join(root, ".hyperflow", "verification", `${bugSpecId}-regression.json`);
  await atomicWriteJson(evidencePath, { version: CURRENT_SCHEMA_VERSION, ...evidence });

  const activeChange = {
    mode: "bugfix" as const,
    specId: bugSpecId,
    taskId,
    precondition: { regressionTestObserved: observedFailing }
  };

  // Record the active change so the tool guard can enforce the precondition on
  // every application-code edit. Re-read state because allocating the task id
  // has already advanced the artifact counters.
  const current = state === null ? null : await repository.readState();
  if (current !== null) {
    await repository.appendAuditEvent({
      id: auditId(),
      runId: null,
      event: "bugfix.started",
      phase: current.phase,
      occurredAt: new Date().toISOString(),
      actor: "tool",
      details: { mode: "bugfix", specId: bugSpecId, taskId }
    });
    await repository.appendAuditEvent({
      id: auditId(),
      runId: null,
      event: observedFailing ? "bugfix.permission.granted" : "bugfix.permission.withheld",
      phase: current.phase,
      occurredAt: new Date().toISOString(),
      actor: "tool",
      details: {
        precondition: "regressionTestObserved",
        regressionTestObserved: observedFailing,
        regressionTest: options.regressionTest ?? null,
        blockers: blockers.map((blocker) => blocker.code)
      }
    });
    await repository.writeState({ ...current, updatedAt: new Date().toISOString(), activeChange });
  }

  return {
    ok: true,
    command: "hf-bugfix" as const,
    bugSpec: { id: bugSpecId, path: join(root, ".hyperflow", "specs", `${bugSpecId}.md`) },
    task,
    activeChange,
    regression: evidence,
    evidencePath,
    appCodeEditsAllowed: observedFailing,
    blockers,
    nextAction: observedFailing ? `Run hf-implement for ${taskId}.` : `Write tests/regression/${bugSpecId}.test.* and observe it fail.`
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

async function nextBugSpecId(root: string): Promise<string> {
  const entries = await readdir(join(root, ".hyperflow", "specs")).catch(() => [] as string[]);
  const numbers = entries
    .map((entry) => /^SPEC-BUG-(\d{4})\.md$/.exec(entry)?.[1])
    .filter((value): value is string => value !== undefined)
    .map((value) => Number.parseInt(value, 10));
  return `SPEC-BUG-${String((numbers.length === 0 ? 0 : Math.max(...numbers)) + 1).padStart(4, "0")}`;
}
