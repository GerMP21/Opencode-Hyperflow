import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { z } from "zod";

import { ArtifactRepository, atomicWriteJson } from "../core/artifacts/index.js";
import type { PermissionContext, PermissionPhase } from "../core/permissions.js";
import { CURRENT_SCHEMA_VERSION, type State, type Task } from "../core/schemas/index.js";
import { hf_run_tests, type TestRunResult } from "../tools/testing.js";

/**
 * The active change workflow — a bugfix or a refactor in progress.
 *
 * The bugfix and refactor commands write this record; the plugin's tool guard
 * reads it to decide whether an application-code edit may proceed. The record
 * is the only place the precondition lives, so the guard, the commands and the
 * status report all agree on it.
 *
 * A workflow stops being active once its task reaches a terminal success
 * status, so finishing the task through the lifecycle tools ends the gate
 * without any extra bookkeeping.
 */

export const CHANGE_WORKFLOW_FILE = "change-workflow.json";

const TestObservationSchema = z.object({
  command: z.string().min(1),
  exitCode: z.number().int().nullable(),
  ok: z.boolean(),
  logPath: z.string().nullable(),
  observedAt: z.string().datetime({ offset: true })
}).strict();

export type TestObservation = z.infer<typeof TestObservationSchema>;

export const ChangeWorkflowRecordSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  kind: z.enum(["bugfix", "refactor"]),
  specId: z.string().regex(/^SPEC-(?:BUG|REFACTOR)-\d{4}$/),
  taskId: z.string().regex(/^TASK-\d{4}$/),
  description: z.string().min(1),
  tests: z.array(z.string().min(1)),
  preconditionSatisfied: z.boolean(),
  precondition: z.string().min(1),
  observation: TestObservationSchema.nullable(),
  evidencePath: z.string().min(1),
  startedAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true })
}).strict();

export type ChangeWorkflowRecord = z.infer<typeof ChangeWorkflowRecordSchema>;

const FINISHED_TASK_STATUSES: ReadonlySet<Task["status"]> = new Set(["completed", "passed", "skipped"]);

export function changeWorkflowPath(root: string): string {
  return join(resolve(root), ".hyperflow", CHANGE_WORKFLOW_FILE);
}

export async function readChangeWorkflow(root: string): Promise<ChangeWorkflowRecord | null> {
  const raw = await readFile(changeWorkflowPath(root), "utf8").catch(() => null);
  if (raw === null) return null;
  const parsed = ChangeWorkflowRecordSchema.safeParse(JSON.parse(raw) as unknown);
  return parsed.success ? parsed.data : null;
}

export async function writeChangeWorkflow(root: string, record: ChangeWorkflowRecord): Promise<string> {
  const path = changeWorkflowPath(root);
  await atomicWriteJson(path, ChangeWorkflowRecordSchema.parse(record));
  return path;
}

/**
 * The record, but only while its task is still open. A finished task ends the
 * workflow; a blocked or failed task keeps the gate in place.
 */
export async function readActiveChangeWorkflow(root: string, repository = new ArtifactRepository(resolve(root))): Promise<ChangeWorkflowRecord | null> {
  const record = await readChangeWorkflow(root);
  if (record === null) return null;
  const tasks = await repository.readTasks();
  const task = tasks?.tasks.find((candidate) => candidate.id === record.taskId);
  if (task !== undefined && FINISHED_TASK_STATUSES.has(task.status)) return null;
  if (tasks?.completed.includes(record.taskId) === true) return null;
  return record;
}

/** The phase-table row and context the permission evaluator needs for an active workflow. */
export function permissionModeFor(record: ChangeWorkflowRecord): { phase: PermissionPhase; context: PermissionContext } {
  return record.kind === "bugfix"
    ? { phase: "BUGFIX", context: { regressionTestObserved: record.preconditionSatisfied, workflowSpecId: record.specId, missingPrecondition: record.precondition } }
    : { phase: "REFACTOR", context: { characterizationSufficient: record.preconditionSatisfied, workflowSpecId: record.specId, missingPrecondition: record.precondition } };
}

/**
 * Resolves the command that runs the given test files: an explicit command
 * wins, otherwise the test map's unit (or integration) command with the files
 * appended. Returns null when no test command is configured.
 */
export async function testCommandFor(root: string, tests: readonly string[], explicit?: string | null): Promise<string | null> {
  if (explicit !== undefined && explicit !== null && explicit.trim() !== "") return explicit.trim();
  const testMap = await new ArtifactRepository(root).readTestMap();
  const base = testMap?.unit ?? testMap?.integration ?? null;
  if (base === null) return null;
  return tests.length === 0 ? base : `${base} -- ${tests.join(" ")}`;
}

export async function observeTests(root: string, command: string, logName: string, timeoutMs?: number): Promise<{ run: TestRunResult; observation: TestObservation }> {
  const run = await hf_run_tests({ targetDir: root, command, logName, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
  return {
    run,
    observation: { command, exitCode: run.exitCode, ok: run.ok, logPath: run.logPath, observedAt: run.finishedAt }
  };
}

export async function auditChangeWorkflow(repository: ArtifactRepository, state: State | null, event: string, details: Record<string, unknown>): Promise<void> {
  if (state === null) return;
  await repository.appendAuditEvent({
    id: `AUD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    runId: null,
    event,
    phase: state.phase,
    occurredAt: new Date().toISOString(),
    actor: "tool",
    details
  });
}

export async function appendTask(repository: ArtifactRepository, task: Task): Promise<void> {
  const tasks = await repository.readTasks();
  await repository.writeTasks({
    version: CURRENT_SCHEMA_VERSION,
    tasks: [...(tasks?.tasks ?? []), task],
    blocked: tasks?.blocked ?? [],
    completed: tasks?.completed ?? []
  });
}

export async function updateTask(repository: ArtifactRepository, taskId: string, patch: Partial<Task>): Promise<Task | null> {
  const tasks = await repository.readTasks();
  if (tasks === null) return null;
  let updated: Task | null = null;
  await repository.writeTasks({
    ...tasks,
    tasks: tasks.tasks.map((task) => {
      if (task.id !== taskId) return task;
      updated = { ...task, ...patch };
      return updated;
    })
  });
  return updated;
}
