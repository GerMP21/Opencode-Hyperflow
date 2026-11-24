import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ArtifactRepository } from "../../core/artifacts/index.js";
import { resolveConcurrency, runParallelScheduler, type SchedulerExecutor, type SchedulerRunResult } from "../../core/scheduler.js";
import { checkPhaseTransition } from "../../core/workflow/command-transition.js";
import { type WorkflowBlocker } from "../../core/workflow/index.js";
import { REPAIR_ATTEMPT_LIMIT } from "../../tools/implementation.js";
import { hf_begin_task } from "../../tools/lifecycle.js";
import { hf_next_task } from "../../tools/tasks.js";
import { rootOf } from "./shared.js";

export type LoopStopReason = "completed" | "checkpoint" | "blocker" | "repair-limit" | "no-task" | "max-iterations";

export interface LoopCommandOptions {
  target: string;
  taskId?: string;
  maxIterations?: number;
  json?: boolean;
  /**
   * Tasks to execute at once. Absent or 1 keeps the sequential loop; a larger
   * value schedules ready tasks through the parallel scheduler, which needs an
   * executor to implement each task in the working directory it hands over.
   */
  parallel?: number | undefined;
  executor?: SchedulerExecutor | undefined;
}

/** A parallel run's result as the loop reports it. */
export interface LoopParallelRun {
  concurrency: number;
  baseRevision: string;
  mergeOrder: string[];
  results: SchedulerRunResult["results"];
  waits: SchedulerRunResult["waits"];
  /** Conditions the run reported rather than resolved, such as serialising a graph with no dependency data. */
  warnings: string[];
  artifactPath: string;
}

const implementationPhases = new Set(["TEST_STRATEGY_READY", "IMPLEMENTING", "IMPLEMENTED"]);

/**
 * `/hf-loop` — advances across tasks without user input and stops at a
 * checkpoint, a blocker, or the repair limit. It never bypasses an approval:
 * the kernel preflight runs for every task before the lifecycle begins.
 *
 * A boundary stops the loop even when other tasks are ready: a blocked or
 * failed task is never stepped around. Every stop reports the boundary, the
 * ready tasks it left unstarted, and the next legal action, so the user can
 * decide rather than discover what the loop skipped.
 */
export async function runLoopCommand(options: LoopCommandOptions) {
  const root = rootOf(options.target);
  const parallel = options.parallel ?? 1;
  if (parallel !== 1) return runParallelLoop(root, parallel, options);
  const repository = new ArtifactRepository(root);
  const maxIterations = options.maxIterations ?? 3;
  let stopReason: LoopStopReason = "max-iterations";
  let blockers: WorkflowBlocker[] = [];
  let task: Awaited<ReturnType<typeof hf_next_task>>["task"] = null;
  const iterations: Array<{ taskId: string; started: boolean; message: string }> = [];
  let readyIds: string[] = [];

  for (let index = 0; index < maxIterations; index += 1) {
    const state = await repository.readState();
    if (state === null) {
      stopReason = "blocker";
      blockers = [{ code: "STATE_MISSING", message: "HyperFlow is not initialized: missing .hyperflow/state.json." }];
      break;
    }
    if (!implementationPhases.has(state.phase)) {
      stopReason = "checkpoint";
      blockers = [{ code: "PHASE_CHECKPOINT", message: `Loop stopped in ${state.phase}: implementation is not the current action.` }];
      break;
    }

    const tasks = await repository.readTasks();
    if (tasks === null) {
      stopReason = "blocker";
      blockers = [{ code: "TASKS_MISSING", message: "No tasks.json found. Run hf-tasks first." }];
      break;
    }

    const next = options.taskId === undefined ? await hf_next_task({ targetDir: root }) : { ok: true, task: tasks.tasks.find((candidate) => candidate.id === options.taskId) ?? null, ready: [], blocked: [], reason: "" };
    if (next.task === null) {
      stopReason = next.ready.length === 0 ? "completed" : "no-task";
      blockers = [{ code: "NO_READY_TASK", message: next.reason || "No unblocked pending task is ready." }];
      break;
    }
    task = next.task;
    readyIds = next.ready.map((candidate) => candidate.id);

    // Checked before anything starts: a blocked or failed task anywhere in the
    // graph stops the loop, even when other work is ready.
    const stuck = tasks.tasks.filter((candidate) => tasks.blocked.includes(candidate.id) || candidate.status === "blocked" || candidate.status === "failed");
    if (stuck.length > 0) {
      stopReason = "blocker";
      task = stuck[0] ?? task;
      blockers = stuck.map((candidate) => ({
        code: "TASK_BLOCKED",
        message: `${candidate.id} is ${candidate.status === "failed" ? "failed" : "blocked"}; the loop will not skip it.`
      }));
      break;
    }

    const attempts = await attemptCount(root, task.id);
    if (attempts >= REPAIR_ATTEMPT_LIMIT) {
      stopReason = "repair-limit";
      blockers = [{ code: "REPAIR_LIMIT_REACHED", message: `${task.id} has exhausted ${String(REPAIR_ATTEMPT_LIMIT)} repair attempts.` }];
      break;
    }

    const preflight = await checkPhaseTransition(root, { command: "hf-loop", targetPhase: "IMPLEMENTING", operations: ["edit-app-code"], taskId: task.id });
    if (!preflight.ok) {
      const needsApproval = preflight.blockers.some((blocker) => ["SPECS_APPROVAL_REQUIRED", "PLAN_APPROVAL_REQUIRED", "APPROVAL_REQUIRED", "PHASE_PRECONDITION_FAILED"].includes(blocker.code));
      stopReason = needsApproval ? "checkpoint" : "blocker";
      blockers = preflight.blockers;
      break;
    }

    try {
      const begin = await hf_begin_task({ targetDir: root, taskId: task.id });
      iterations.push({ taskId: task.id, started: begin.ok, message: begin.message });
      if (!begin.ok) {
        stopReason = "blocker";
        blockers = [{ code: begin.blocked ? "IMPLEMENTATION_BLOCKED" : "RED_TEST_REQUIRED", message: begin.message }];
        break;
      }
      // The lifecycle requires model edits between calls; stop for the next turn.
      stopReason = "checkpoint";
      blockers = [{ code: "MODEL_STEP_REQUIRED", message: `${task.id} started with a failing test. Complete the implementation, then rerun hf-loop or hf-implement.` }];
      break;
    } catch (error) {
      stopReason = "blocker";
      blockers = [{ code: "IMPLEMENTATION_FAILED", message: error instanceof Error ? error.message : String(error) }];
      break;
    }
  }

  const started = new Set(iterations.filter((iteration) => iteration.started).map((iteration) => iteration.taskId));
  const remainingReady = readyIds.filter((id) => !started.has(id) && id !== task?.id);

  return {
    ok: stopReason === "completed" || stopReason === "checkpoint",
    command: "hf-loop" as const,
    mode: "sequential" as const,
    stopped: true,
    stopReason,
    task,
    iterations,
    blockers,
    /** Ready tasks the loop left unstarted because a boundary stopped it. */
    remainingReady,
    run: null,
    nextAction: nextActionFor(stopReason, task?.id ?? null, blockers)
  };
}

/**
 * The parallel branch of `/hf-loop`.
 *
 * The scheduler owns the ordering, the isolation and the merge; this branch
 * only validates the request, supplies the executor the caller handed over,
 * and reports the run. Without an executor it refuses: a command module cannot
 * implement a task by itself, so a parallel run with nobody to drive the child
 * sessions would be a request the product cannot honour.
 */
async function runParallelLoop(root: string, requested: number, options: LoopCommandOptions) {
  const repository = new ArtifactRepository(root);
  const refuse = (stopReason: LoopStopReason, blockers: WorkflowBlocker[], nextAction: string) => ({
    ok: false,
    command: "hf-loop" as const,
    mode: "parallel" as const,
    stopped: true,
    stopReason,
    task: null,
    iterations: [] as Array<{ taskId: string; started: boolean; message: string }>,
    blockers,
    remainingReady: [] as string[],
    run: null,
    nextAction
  });

  let concurrency: number;
  try {
    concurrency = resolveConcurrency(requested);
  } catch (error) {
    return refuse("blocker", [{ code: "CONCURRENCY_INVALID", message: error instanceof Error ? error.message : String(error) }], "Use a concurrency between 1 and 16, or omit --parallel for sequential execution.");
  }

  const state = await repository.readState();
  if (state === null) {
    return refuse("blocker", [{ code: "STATE_MISSING", message: "HyperFlow is not initialized: missing .hyperflow/state.json." }], "Run /hf-init first.");
  }
  if (!implementationPhases.has(state.phase)) {
    return refuse("checkpoint", [{ code: "PHASE_CHECKPOINT", message: `Loop stopped in ${state.phase}: implementation is not the current action.` }], "Run the command for the current phase (see /hf-status); the loop only runs during implementation.");
  }
  if (options.executor === undefined) {
    return refuse(
      "blocker",
      [{ code: "EXECUTOR_REQUIRED", message: "Parallel execution needs a session driver: the executor that implements one task in the working directory the scheduler hands it. Run the loop from the plugin, which supplies one, or run without --parallel." }],
      "Run /hf-loop without --parallel for sequential execution."
    );
  }

  const run = await runParallelScheduler(root, { repository, concurrency, executor: options.executor });
  const iterations = run.results.map((result) => ({
    taskId: result.taskId,
    started: result.status !== "skipped",
    message: result.reason === null ? result.status : `${result.status}: ${result.reason}`
  }));
  const failed = run.results.filter((result) => result.status === "failed" || result.status === "blocked");
  const stopReason: LoopStopReason = failed.length > 0 ? "blocker" : "completed";
  const blockers: WorkflowBlocker[] = failed.map((result) => ({
    code: result.status === "failed" ? "TASK_FAILED" : "TASK_BLOCKED",
    message: `${result.taskId} ${result.status}${result.reason === null ? "" : `: ${result.reason}`}`
  }));
  const parallelRun: LoopParallelRun = {
    concurrency: run.concurrency,
    baseRevision: run.baseRevision,
    mergeOrder: run.mergeOrder,
    results: run.results,
    waits: run.waits,
    warnings: run.warnings,
    artifactPath: run.artifactPath
  };

  return {
    ok: stopReason === "completed",
    command: "hf-loop" as const,
    mode: "parallel" as const,
    stopped: true,
    stopReason,
    task: null,
    iterations,
    blockers,
    remainingReady: [] as string[],
    run: parallelRun,
    nextAction: stopReason === "completed" ? "Run /hf-verify." : nextActionFor(stopReason, failed[0]?.taskId ?? null, blockers)
  };
}

/** The next legal action for each boundary, phrased for the user. */
function nextActionFor(reason: LoopStopReason, taskId: string | null, blockers: readonly WorkflowBlocker[]): string {
  const subject = taskId ?? "the current task";
  switch (reason) {
    case "checkpoint":
      if (blockers.some((blocker) => blocker.code === "MODEL_STEP_REQUIRED")) {
        return `Implement ${subject}, record each attempt with hf_record_attempt, and finish with hf_complete_task; then rerun /hf-loop.`;
      }
      if (blockers.some((blocker) => blocker.code === "PHASE_CHECKPOINT")) {
        return "Run the command for the current phase (see /hf-status); the loop only runs during implementation.";
      }
      return `Grant the missing approval (${blockers.map((blocker) => blocker.code).join(", ")}), then rerun /hf-loop.`;
    case "blocker":
      return `Resolve ${subject} — fix it, or re-plan it with /hf-replan — before rerunning /hf-loop.`;
    case "repair-limit":
      return `Decide with the user how to proceed with ${subject}: re-plan it with /hf-replan, or split it. The loop will not attempt another repair.`;
    case "completed":
      return "Run /hf-verify.";
    case "no-task":
      return "Complete or unblock the prerequisites of the remaining tasks, then rerun /hf-loop.";
    case "max-iterations":
      return "Rerun /hf-loop to continue.";
  }
}

async function attemptCount(root: string, taskId: string): Promise<number> {
  const raw = await readFile(join(root, ".hyperflow", "verification", `${taskId}-implementation.json`), "utf8").catch(() => null);
  if (raw === null) return 0;
  try {
    const parsed = JSON.parse(raw) as { attempts?: unknown };
    return Array.isArray(parsed.attempts) ? parsed.attempts.length : 0;
  } catch {
    return 0;
  }
}
