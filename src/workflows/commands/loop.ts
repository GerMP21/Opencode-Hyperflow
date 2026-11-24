import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { ArtifactRepository } from "../../core/artifacts/index.js";
import {
  resolveConcurrency,
  resolveMaxTasks,
  runParallelScheduler,
  type SchedulerExecutor,
  type SchedulerRunResult,
  type SchedulerTaskVerifier
} from "../../core/scheduler.js";
import { type ApprovalKind, type Task } from "../../core/schemas/index.js";
import { checkPhaseTransition } from "../../core/workflow/command-transition.js";
import { type WorkflowBlocker } from "../../core/workflow/index.js";
import { findPendingApproval, hf_request_approval, listPendingApprovals } from "../../tools/approvals.js";
import { REPAIR_ATTEMPT_LIMIT } from "../../tools/implementation.js";
import { hf_begin_task, readImplementationEvidence } from "../../tools/lifecycle.js";
import { hf_next_task } from "../../tools/tasks.js";
import { rootOf } from "./shared.js";

export type LoopMode = "sequential" | "serial" | "parallel" | "conflict" | "unknown";

export type LoopStopReason =
  | "completed"
  | "checkpoint"
  | "blocker"
  | "repair-limit"
  | "no-task"
  | "max-iterations"
  | "task-cap";

export interface RequestedApproval {
  readonly kind: ApprovalKind;
  readonly id: string;
  readonly resources: string[];
  /** True when an equivalent pending request already existed and was reused. */
  readonly reused: boolean;
}

export interface LoopIteration {
  taskId: string;
  started: boolean;
  message: string;
}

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
  parallel?: number | null | undefined;
  /** Run the graph one task at a time through the scheduler. */
  serial?: boolean | undefined;
  /** Stop after this many dispatches. Absent or null means no cap. */
  serialCap?: number | null | undefined;
  /** A cap the parser already rejected, reported instead of dispatching. */
  serialCapError?: string | null | undefined;
  /** A mode flag the command does not recognise, such as `--auto`. */
  unknownMode?: string | null | undefined;
  executor?: SchedulerExecutor | undefined;
}

/** A scheduler run as the loop reports it. */
export interface LoopParallelRun {
  concurrency: number;
  baseRevision: string;
  mergeOrder: string[];
  results: SchedulerRunResult["results"];
  waits: SchedulerRunResult["waits"];
  /** Conditions the run reported rather than resolved, such as serialising a graph with no dependency data. */
  warnings: string[];
  artifactPath: string;
  dispatched: number;
  halted: boolean;
  remaining: string[];
}

export interface LoopCommandResult {
  ok: boolean;
  command: "hf-loop";
  mode: LoopMode;
  stopped: true;
  stopReason: LoopStopReason;
  task: Task | null;
  iterations: LoopIteration[];
  blockers: WorkflowBlocker[];
  /** Ready tasks this invocation left unstarted. */
  remainingReady: string[];
  /** Every task the run selected and never dispatched. */
  remaining: string[];
  /** Tasks handed to a worker, including ones that later failed. */
  dispatched: number;
  completed: number;
  failed: number;
  /** Pending approvals the run discovered or asked for, never resolved. */
  approvals: RequestedApproval[];
  run: LoopParallelRun | null;
  nextAction: string;
}

const implementationPhases = new Set(["TEST_STRATEGY_READY", "IMPLEMENTING", "IMPLEMENTED"]);

/** The approval kind a kernel blocker asks for, or null when it asks for none. */
const APPROVAL_BLOCKER_KINDS: Readonly<Record<string, ApprovalKind>> = {
  SPECS_APPROVAL_REQUIRED: "specs",
  PLAN_APPROVAL_REQUIRED: "plan",
  APPROVAL_REQUIRED: "dependency"
};

const APPROVAL_KINDS = new Set<string>([
  "specs",
  "plan",
  "dependency",
  "migration",
  "security-critical-code",
  "delete-files",
  "commit",
  "deploy",
  "refactor-behavior-change",
  "replan"
]);

/**
 * `/hf-loop` — advances across tasks without user input and stops at a
 * checkpoint, a blocker, a dispatch cap, or the repair limit. It never bypasses
 * an approval: the kernel preflight runs for every task before the lifecycle
 * begins, and a missing approval is recorded as a pending request the user
 * resolves.
 *
 * Three modes share one result contract:
 *
 *  - the default path starts one task and hands control back to the model;
 *  - `--serial [N]` runs the graph one task at a time through the scheduler;
 *  - `--parallel N` runs up to N non-colliding tasks concurrently.
 *
 * Every scheduler mode verifies each worker before advancing. A worker that
 * returns without a completed task and green evidence is reported as
 * incomplete and is never recorded as complete.
 */
export async function runLoopCommand(options: LoopCommandOptions): Promise<LoopCommandResult> {
  const root = rootOf(options.target);

  if (options.unknownMode !== undefined && options.unknownMode !== null && options.unknownMode !== "") {
    return refuse(
      "unknown",
      "blocker",
      [{
        code: "MODE_UNKNOWN",
        message: `Unknown loop mode "${options.unknownMode}". Use --serial or --serial N for autonomous serial execution, or --parallel N for concurrent execution.`
      }],
      "Use /hf-loop --serial to run tasks one at a time."
    );
  }

  const serial = options.serial === true;
  const parallel = options.parallel ?? null;

  if (serial && parallel !== null) {
    return refuse(
      "conflict",
      "blocker",
      [{
        code: "MODE_CONFLICT",
        message: "--serial and --parallel cannot be combined: a run is either serial or concurrent. Choose one."
      }],
      "Run /hf-loop --serial or /hf-loop --parallel N, not both."
    );
  }

  if (serial) {
    if (options.serialCapError !== undefined && options.serialCapError !== null) {
      return refuse("serial", "blocker", [{ code: "SERIAL_CAP_INVALID", message: options.serialCapError }], "Use /hf-loop --serial or /hf-loop --serial <positive integer>.");
    }
    let cap: number | null;
    try {
      cap = resolveMaxTasks(options.serialCap ?? undefined);
    } catch (error) {
      return refuse("serial", "blocker", [{ code: "SERIAL_CAP_INVALID", message: errorMessage(error) }], "Use /hf-loop --serial or /hf-loop --serial <positive integer>.");
    }
    return runScheduledLoop(root, "serial", 1, false, cap, options);
  }

  if (parallel !== null && parallel !== 1) {
    return runScheduledLoop(root, "parallel", parallel, true, null, options);
  }

  return runSequentialLoop(root, options);
}

/**
 * The default branch: start one task and stop for the model to finish it.
 *
 * A boundary stops the loop even when other tasks are ready: a blocked or
 * failed task is never stepped around. Every stop reports the boundary, the
 * ready tasks it left unstarted, and the next legal action.
 */
async function runSequentialLoop(root: string, options: LoopCommandOptions): Promise<LoopCommandResult> {
  const repository = new ArtifactRepository(root);
  const maxIterations = options.maxIterations ?? 3;
  let stopReason: LoopStopReason = "max-iterations";
  let blockers: WorkflowBlocker[] = [];
  let approvals: RequestedApproval[] = [];
  let task: Task | null = null;
  const iterations: LoopIteration[] = [];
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
      // A missing approval is requested, never granted. The request is durable
      // and its identifier is reported so the user can resolve it.
      approvals = await requestApprovalsForBlockers(root, task, preflight.blockers);
      const requested = approvals.map((approval) =>
        `Recorded pending ${approval.kind} approval ${approval.id}${approval.reused ? " (reused an existing request)" : ""} covering ${approval.resources.length === 0 ? "no named resources" : approval.resources.join(", ")}.`
      );
      const needsApproval = preflight.blockers.some((blocker) => ["SPECS_APPROVAL_REQUIRED", "PLAN_APPROVAL_REQUIRED", "APPROVAL_REQUIRED", "PHASE_PRECONDITION_FAILED"].includes(blocker.code));
      stopReason = needsApproval ? "checkpoint" : "blocker";
      blockers = [...preflight.blockers, ...requested.map((message) => ({ code: "APPROVAL_REQUESTED", message }))];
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
      blockers = [{ code: "IMPLEMENTATION_FAILED", message: errorMessage(error) }];
      break;
    }
  }

  const started = new Set(iterations.filter((iteration) => iteration.started).map((iteration) => iteration.taskId));
  const remainingReady = readyIds.filter((id) => !started.has(id) && id !== task?.id);

  return {
    ok: stopReason === "completed" || stopReason === "checkpoint",
    command: "hf-loop",
    mode: "sequential",
    stopped: true,
    stopReason,
    task,
    iterations,
    blockers,
    remainingReady,
    remaining: remainingReady,
    dispatched: started.size,
    completed: 0,
    failed: 0,
    approvals,
    run: null,
    nextAction: nextActionFor(stopReason, task?.id ?? null, blockers)
  };
}

/**
 * The serial and concurrent branches, which share the scheduler.
 *
 * The scheduler owns ordering, isolation, merging and the cap; this branch
 * supplies the executor the caller handed over and a verifier that decides
 * whether a worker really finished. It refuses before scheduling anything when
 * the state, the phase or the executor make the run impossible.
 */
async function runScheduledLoop(
  root: string,
  mode: "serial" | "parallel",
  requestedConcurrency: number,
  isolate: boolean,
  cap: number | null,
  options: LoopCommandOptions
): Promise<LoopCommandResult> {
  const repository = new ArtifactRepository(root);

  let concurrency: number;
  try {
    concurrency = mode === "serial" ? 1 : resolveConcurrency(requestedConcurrency);
  } catch (error) {
    return refuse(
      mode,
      "blocker",
      [{ code: "CONCURRENCY_INVALID", message: errorMessage(error) }],
      "Use a concurrency between 1 and 16, or omit --parallel for sequential execution."
    );
  }

  const state = await repository.readState();
  if (state === null) {
    return refuse(mode, "blocker", [{ code: "STATE_MISSING", message: "HyperFlow is not initialized: missing .hyperflow/state.json." }], "Run /hf-init first.");
  }
  if (!implementationPhases.has(state.phase)) {
    return refuse(mode, "checkpoint", [{ code: "PHASE_CHECKPOINT", message: `Loop stopped in ${state.phase}: implementation is not the current action.` }], "Run the command for the current phase (see /hf-status); the loop only runs during implementation.");
  }
  if (options.executor === undefined) {
    return refuse(
      mode,
      "blocker",
      [{ code: "EXECUTOR_REQUIRED", message: `${mode === "serial" ? "Serial" : "Parallel"} execution needs a session driver: the executor that implements one task in the working directory the scheduler hands it. Run the loop from the plugin, which supplies one, or run without --${mode}.` }],
      `Run /hf-loop without --${mode} for the single-task starter.`
    );
  }

  const run = await runParallelScheduler(root, {
    repository,
    concurrency,
    isolate,
    ...(cap === null ? {} : { maxTasks: cap }),
    executor: options.executor,
    verify: createTaskVerifier()
  });

  const iterations: LoopIteration[] = run.results.map((result) => ({
    taskId: result.taskId,
    started: result.status !== "skipped",
    message: result.reason === null ? result.status : `${result.status}: ${result.reason}`
  }));

  const approvals: RequestedApproval[] = [];
  const blockers: WorkflowBlocker[] = [];
  const failedResults = run.results.filter((result) => result.status === "failed" || result.status === "blocked");
  for (const result of failedResults) {
    if (result.approvalId !== null) {
      let approval: RequestedApproval | null = null;
      if (result.approvalKind !== null && APPROVAL_KINDS.has(result.approvalKind)) {
        approval = await requestApproval(root, result.approvalKind, result.approvalResources, `${result.taskId} stopped for an approval.`);
      }
      if (approval !== null) approvals.push(approval);
      blockers.push({
        code: "APPROVAL_REQUIRED",
        message: `${result.taskId} stopped for approval ${approval?.id ?? result.approvalId} (${result.approvalKind ?? "pending"}). Resolve it, then rerun the loop.`
      });
      continue;
    }
    if (result.verified === false) {
      blockers.push({
        code: "EXECUTOR_INCOMPLETE",
        message: `${result.taskId} did not finish: ${result.reason ?? "the worker returned without marking the task complete and green."}`
      });
      continue;
    }
    blockers.push({
      code: result.status === "failed" ? "TASK_FAILED" : "TASK_BLOCKED",
      message: `${result.taskId} ${result.status}${result.reason === null ? "" : `: ${result.reason}`}`
    });
  }

  const stopReason: LoopStopReason = failedResults.length > 0 ? "blocker" : run.remaining.length > 0 ? "task-cap" : "completed";
  const parallelRun: LoopParallelRun = {
    concurrency: run.concurrency,
    baseRevision: run.baseRevision,
    mergeOrder: run.mergeOrder,
    results: run.results,
    waits: run.waits,
    warnings: run.warnings,
    artifactPath: run.artifactPath,
    dispatched: run.dispatched,
    halted: run.halted,
    remaining: run.remaining
  };

  return {
    ok: stopReason === "completed" || stopReason === "task-cap",
    command: "hf-loop",
    mode,
    stopped: true,
    stopReason,
    task: null,
    iterations,
    blockers,
    remainingReady: run.remaining,
    remaining: run.remaining,
    dispatched: run.dispatched,
    completed: run.results.filter((result) => result.status === "completed").length,
    failed: run.results.filter((result) => result.status === "failed").length,
    approvals,
    run: parallelRun,
    nextAction: nextActionFor(stopReason, failedResults[0]?.taskId ?? null, blockers, mode)
  };
}

/**
 * The per-task verifier shared by both scheduler modes.
 *
 * A task is complete only when the task graph in the directory the worker ran
 * in records it completed and the last recorded attempt passed. Missing
 * evidence is incomplete, never a pass. When the worker stopped for an
 * approval it requested, the verdict names the pending request so the caller
 * can report `APPROVAL_REQUIRED` instead of a bare incomplete.
 */
export function createTaskVerifier(): SchedulerTaskVerifier {
  return async (task, context) => {
    const repository = new ArtifactRepository(context.workingDirectory);
    const tasksFile = await repository.readTasks();
    if (tasksFile === null) {
      return { ok: false, reason: `${task.id} did not verify: ${context.workingDirectory} has no .hyperflow/tasks.json.` };
    }

    const recorded = tasksFile.tasks.find((candidate) => candidate.id === task.id);
    const completed =
      tasksFile.completed.includes(task.id) || recorded?.status === "passed" || recorded?.status === "completed";
    if (!completed) {
      const pending = await pendingApprovalFor(context.workingDirectory, task.id);
      if (pending !== null) {
        return {
          ok: false,
          reason: `${task.id} stopped for a pending ${pending.kind} approval and did not complete the task.`,
          approvalId: pending.id,
          approvalKind: pending.kind,
          approvalResources: pending.resources
        };
      }
      // The host's own permission prompt is separate from a HyperFlow approval
      // record. When the worker left one open, report it so the run names the
      // prompt instead of a bare incomplete; the user resolves it in the host.
      const hostPending = await readHostPendingApprovals(context.workingDirectory, task.id);
      if (hostPending.length > 0) {
        const first = hostPending[0];
        return {
          ok: false,
          reason: `${task.id} stopped at a host permission prompt (${first?.action ?? "permission"}) and did not complete the task.`,
          approvalId: first?.id ?? null,
          approvalKind: null,
          approvalResources: first?.resources ?? []
        };
      }
      return { ok: false, reason: `${task.id} was not recorded completed: the worker returned without finishing the task.` };
    }

    const evidence = await readImplementationEvidence(context.workingDirectory, task.id);
    if (evidence === null) {
      return { ok: false, reason: `${task.id} is marked completed but has no implementation evidence.` };
    }
    const last = evidence.attempts.at(-1);
    if (last === undefined) {
      return { ok: false, reason: `${task.id} has no recorded attempt, so its completion is not evidenced.` };
    }
    if (last.test.ok !== true) {
      return { ok: false, reason: `${task.id} is marked completed but its last recorded test failed.` };
    }
    return { ok: true, reason: null };
  };
}

async function pendingApprovalFor(directory: string, taskId: string) {
  const pending = await listPendingApprovals(directory);
  if (pending.length === 0) return null;
  const named = pending.filter((approval) => approval.relatedArtifacts.includes(taskId));
  return named.at(-1) ?? pending.at(-1) ?? null;
}

/** A permission prompt the host left open for a worker session. */
export interface HostPendingApproval {
  readonly id: string;
  readonly action: string;
  readonly resources: string[];
}

/**
 * Records the host permission prompts a worker left open, so the verifier can
 * tell "waiting for the user" apart from "the worker gave up". The plugin's own
 * approval record is still the one the user resolves through HyperFlow; this
 * marker only upgrades the report.
 */
export async function recordHostPendingApprovals(directory: string, taskId: string, pending: readonly HostPendingApproval[]): Promise<void> {
  if (pending.length === 0) return;
  await mkdir(join(directory, ".hyperflow", "verification"), { recursive: true });
  await writeFile(
    join(directory, ".hyperflow", "verification", `${taskId}-host-approvals.json`),
    JSON.stringify({ taskId, requests: pending }, null, 2),
    "utf8"
  );
}

async function readHostPendingApprovals(directory: string, taskId: string): Promise<HostPendingApproval[]> {
  try {
    const raw = await readFile(join(directory, ".hyperflow", "verification", `${taskId}-host-approvals.json`), "utf8");
    const parsed = JSON.parse(raw) as { requests?: unknown };
    if (!Array.isArray(parsed.requests)) return [];
    return parsed.requests.flatMap((entry) => {
      if (typeof entry !== "object" || entry === null) return [];
      const record = entry as { id?: unknown; action?: unknown; resources?: unknown };
      if (typeof record.id !== "string") return [];
      return [{
        id: record.id,
        action: typeof record.action === "string" ? record.action : "permission",
        resources: Array.isArray(record.resources) ? record.resources.filter((resource): resource is string => typeof resource === "string") : []
      }];
    });
  } catch {
    return [];
  }
}

/**
 * Records a pending approval, reusing an equivalent request when one already
 * exists. It never resolves or grants anything: the decision is the user's.
 */
async function requestApproval(root: string, kind: string, resources: readonly string[], reason: string): Promise<RequestedApproval | null> {
  if (!APPROVAL_KINDS.has(kind)) return null;
  const normalized = [...new Set(resources.map((resource) => resource.trim()).filter((resource) => resource.length > 0))];
  const existing = await findPendingApproval({ targetDir: root, kind, resources: normalized });
  if (existing !== null) {
    return { kind: existing.kind, id: existing.id, resources: [...existing.resources], reused: true };
  }
  const requested = await hf_request_approval({ targetDir: root, kind, resources: normalized, reason });
  if (!requested.ok || requested.approval === null) return null;
  return { kind: requested.kind ?? (kind as ApprovalKind), id: requested.approval.id, resources: [...requested.resources], reused: false };
}

/** Maps the kernel's approval blockers to kinds and records a pending request for each. */
async function requestApprovalsForBlockers(root: string, task: Task, blockers: readonly WorkflowBlocker[]): Promise<RequestedApproval[]> {
  const approvals: RequestedApproval[] = [];
  for (const blocker of blockers) {
    const kind = APPROVAL_BLOCKER_KINDS[blocker.code];
    if (kind === undefined) continue;
    const approval = await requestApproval(root, kind, approvalResourcesFor(kind, task), blocker.message);
    if (approval !== null) approvals.push(approval);
  }
  return approvals;
}

function approvalResourcesFor(kind: ApprovalKind, task: Task): string[] {
  switch (kind) {
    case "specs":
      return [...task.specIds];
    case "plan":
      return [task.planId];
    case "dependency":
      return [task.id];
    default:
      return [];
  }
}

function refuse(mode: LoopMode, stopReason: LoopStopReason, blockers: WorkflowBlocker[], nextAction: string): LoopCommandResult {
  return {
    ok: false,
    command: "hf-loop",
    mode,
    stopped: true,
    stopReason,
    task: null,
    iterations: [],
    blockers,
    remainingReady: [],
    remaining: [],
    dispatched: 0,
    completed: 0,
    failed: 0,
    approvals: [],
    run: null,
    nextAction
  };
}

/** The next legal action for each boundary, phrased for the user. */
function nextActionFor(reason: LoopStopReason, taskId: string | null, blockers: readonly WorkflowBlocker[], mode: LoopMode = "sequential"): string {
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
      if (blockers.some((blocker) => blocker.code === "APPROVAL_REQUIRED")) {
        return `Resolve the pending approval, then rerun /hf-loop ${mode === "parallel" ? "--parallel N" : "--serial"}.`;
      }
      return `Resolve ${subject} — fix it, or re-plan it with /hf-replan — before rerunning /hf-loop.`;
    case "repair-limit":
      return `Decide with the user how to proceed with ${subject}: re-plan it with /hf-replan, or split it. The loop will not attempt another repair.`;
    case "completed":
      return "Run /hf-verify.";
    case "task-cap":
      return mode === "parallel"
        ? "Rerun /hf-loop --parallel N to continue with the remaining tasks, or /hf-verify if the graph is done."
        : "Rerun /hf-loop --serial to continue with the remaining tasks, or /hf-verify if the graph is done.";
    case "no-task":
      return "Complete or unblock the prerequisites of the remaining tasks, then rerun /hf-loop.";
    case "max-iterations":
      return "Rerun /hf-loop to continue.";
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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
