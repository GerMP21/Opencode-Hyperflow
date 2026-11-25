import { ArtifactRepository } from "../core/artifacts/index.js";
import { type State, type Task, type TasksFile } from "../core/schemas/index.js";

/**
 * Workflow state tools.
 *
 * `hf_read_state` and `hf_update_task` read and mutate the project state.
 * `hf_write_state` deliberately cannot set the workflow phase: only the
 * workflow kernel may advance a phase, so that transitions stay legal and
 * audited. A write that asks for a phase change is refused and reported.
 */

export interface ReadStateOptions {
  targetDir: string;
}

export interface ReadStateResult {
  ok: boolean;
  initialized: boolean;
  state: State | null;
  path: string;
}

export interface WriteStateOptions {
  targetDir: string;
  currentTaskId?: string | null | undefined;
  activePlanId?: string | null | undefined;
  stackStatus?: State["project"]["stackStatus"] | null | undefined;
}

export interface WriteStateResult {
  ok: boolean;
  state: State;
  path: string;
  refused?: string;
}

/** The statuses a direct task edit may set. Completion and skipping are not editable here. */
export type UpdatableTaskStatus = "pending" | "in_progress" | "blocked" | "failed";

export interface UpdateTaskOptions {
  targetDir: string;
  taskId: string;
  status: UpdatableTaskStatus;
  note?: string | null;
}

export interface UpdateTaskResult {
  ok: boolean;
  task: Task | null;
  path: string;
  error?: string;
}

const UPDATABLE_TASK_STATUSES = new Set<string>(["pending", "in_progress", "blocked", "failed"]);

export async function hf_read_state(options: ReadStateOptions): Promise<ReadStateResult> {
  const repository = new ArtifactRepository(options.targetDir);
  const state = await repository.readState();
  return {
    ok: state !== null,
    initialized: state !== null,
    state,
    path: repository.hyperflowDir,
  };
}

/**
 * Writes selected state fields.
 *
 * The workflow phase is NOT writable here. A caller that passes `phase` is
 * refused: phase changes go through the workflow kernel so that every
 * transition is legal and audited.
 */
export async function hf_write_state(options: WriteStateOptions & { phase?: unknown }): Promise<WriteStateResult> {
  const repository = new ArtifactRepository(options.targetDir);
  const current = await repository.readState();
  if (current === null) {
    throw new Error("HyperFlow is not initialized: missing .hyperflow/state.json.");
  }

  if (options.phase !== undefined) {
    return {
      ok: false,
      state: current,
      path: repository.hyperflowDir,
      refused:
        "The workflow phase cannot be written directly. Use the command that advances the workflow so the kernel can validate the transition and record it.",
    };
  }

  const next: State = {
    ...current,
    currentTaskId: options.currentTaskId === undefined ? current.currentTaskId : options.currentTaskId,
    activePlanId: options.activePlanId === undefined ? current.activePlanId : options.activePlanId,
    project: {
      ...current.project,
      stackStatus:
        options.stackStatus === undefined || options.stackStatus === null ? current.project.stackStatus : options.stackStatus,
    },
    updatedAt: new Date().toISOString(),
  };

  const state = await repository.writeState(next);
  return { ok: true, state, path: repository.hyperflowDir };
}

export async function hf_update_task(options: UpdateTaskOptions): Promise<UpdateTaskResult> {
  const repository = new ArtifactRepository(options.targetDir);
  const tasks: TasksFile | null = await repository.readTasks();
  if (tasks === null) {
    return { ok: false, task: null, path: repository.hyperflowDir, error: "No tasks.json found. Run /hf-tasks first." };
  }

  const index = tasks.tasks.findIndex((task) => task.id === options.taskId);
  if (index === -1) {
    return { ok: false, task: null, path: repository.hyperflowDir, error: `Unknown task id: ${options.taskId}` };
  }

  const previous = tasks.tasks[index]!;
  const requestedStatus: string = options.status;
  if (!UPDATABLE_TASK_STATUSES.has(requestedStatus)) {
    const terminal = requestedStatus === "passed" || requestedStatus === "completed" || requestedStatus === "skipped";
    return {
      ok: false,
      task: previous,
      path: repository.hyperflowDir,
      error: terminal
        ? `${requestedStatus} cannot be written through hf_update_task. Call hf_complete_task with recorded evidence to finish a task.`
        : `Unknown task status "${requestedStatus}". hf_update_task accepts pending, in_progress, blocked, or failed.`
    };
  }
  const updated: Task = { ...previous, status: options.status };
  const nextTasks = tasks.tasks.map((task, position) => (position === index ? updated : task));
  const next: TasksFile = {
    ...tasks,
    tasks: nextTasks,
    blocked: nextTasks.filter((task) => task.status === "blocked").map((task) => task.id),
    completed: nextTasks.filter((task) => task.status === "completed" || task.status === "passed").map((task) => task.id),
  };

  await repository.writeTasks(next);
  await repository.appendAuditEvent({
    id: `AUD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    runId: null,
    event: "task.status.changed",
    phase: (await repository.readState())?.phase ?? "EMPTY",
    occurredAt: new Date().toISOString(),
    actor: "system",
    details: { taskId: options.taskId, from: previous.status, to: options.status, note: options.note ?? null },
  });

  return { ok: true, task: updated, path: repository.hyperflowDir };
}
