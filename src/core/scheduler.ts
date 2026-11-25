import { createHash } from "node:crypto";
import { access, copyFile, cp, mkdir, mkdtemp, readFile, readdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { ArtifactRepository, atomicWriteJson } from "./artifacts/index.js";
import type { Task, TasksFile } from "./schemas/index.js";
import {
  describeWorkspaceBoundary,
  findUnknownTaskRepositories,
  loadWorkspace,
  repositoryForTask,
  type ResolvedWorkspace,
  type ResolvedWorkspaceRepository
} from "./workspace.js";

/**
 * The parallel scheduler.
 *
 * The scheduler decides what may run at the same time. It derives that
 * decision from the task graph — declared dependencies and expected files —
 * and never from a stored "parallelizable" flag alone.
 *
 * The rules it enforces:
 *
 *  - a task starts only when every dependency completed successfully;
 *  - a task whose dependency failed or was blocked is itself blocked, and the
 *    prerequisite is named;
 *  - two tasks that touch the same file never run at the same time;
 *  - a task that runs concurrently with another runs in its own copy of the
 *    repository it is bound to, and its result is merged back in a
 *    deterministic order;
 *  - a merge conflict blocks the task instead of discarding it;
 *  - a run that was interrupted resumes without repeating completed work;
 *  - concurrency is bounded and configured, never inferred;
 *  - a worker's result is verified before it is recorded complete, and an
 *    unverified worker blocks the run;
 *  - new dispatch stops after a failure; work already in flight drains;
 *  - a run may be capped at a number of dispatches and reports what it left;
 *  - every task the run selected appears exactly once in the results.
 *
 * Why batches rather than a free-running pool: a free pool merges in
 * completion order, which makes the merged tree depend on wall-clock timing,
 * and it hands a dependent task a copy made before its prerequisite was
 * merged. The scheduler therefore runs a batch of mutually independent tasks,
 * waits for the whole batch, merges it by task identifier, and only then makes
 * the next batch's copies from the merged tree. The batch composition depends
 * only on the graph and on previous outcomes, so the same inputs always give
 * the same merge order and the same tree.
 */

export type SchedulerTaskStatus = "completed" | "failed" | "blocked" | "skipped" | "running";

/** The smallest concurrency a run may use. */
export const MIN_CONCURRENCY = 1;
/** The largest concurrency a run may use. */
export const MAX_CONCURRENCY = 16;
/** The concurrency used when none is configured. */
export const DEFAULT_CONCURRENCY = 4;

export interface SchedulerConflict {
  taskId: string;
  files: string[];
}

export interface SchedulerGroup {
  id: string;
  taskIds: string[];
  files: string[];
  serialized: boolean;
  conflicts: SchedulerConflict[];
}

export interface SchedulerTaskContext {
  groupId: string;
  filesLocked: string[];
  executionOrder: number;
  conflictsWith: string[];
  /** The registered repository the task is bound to. */
  repository: string;
  /** The isolated copy the task runs in, or the repository itself when isolation is off. */
  workingDirectory: string;
  /** The revision this task's copy was created from; shared by every task in its batch. */
  baseRevision: string;
}

export interface SchedulerTaskResult {
  taskId: string;
  groupId: string;
  status: SchedulerTaskStatus;
  repository: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  executionOrder: number;
  /** The batch the task ran in; tasks in one batch ran concurrently. Zero when it never ran. */
  batch: number;
  filesLocked: string[];
  conflictsWith: string[];
  error: string | null;
  /** Why the task was blocked or skipped, when it was. */
  reason: string | null;
  /**
   * The verifier's verdict: true when it accepted the worker, false when it
   * rejected it, null when the run had no verifier.
   */
  verified: boolean | null;
  /** A pending approval the worker stopped for, when the verifier named one. */
  approvalId: string | null;
  /** The kind and resources of that pending approval. */
  approvalKind: string | null;
  approvalResources: string[];
  /** The files the task changed, relative to its repository. */
  changedFiles: string[];
  /** The task that blocked this one: a failed prerequisite, or the task whose merge it conflicted with. */
  blockedBy: string | null;
  /** Where a task blocked at merge-back left its result, so the work is not lost. */
  preservedCopy: string | null;
}

export interface SchedulerRunResult {
  version: 1;
  /** False while the run is still in progress; an artifact left at false was interrupted. */
  finished: boolean;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  groups: SchedulerGroup[];
  results: SchedulerTaskResult[];
  artifactPath: string;
  /** The concurrency the run actually used. */
  concurrency: number;
  /** The revision of the workspace when the run started. */
  baseRevision: string;
  /** The tasks that were ready but waited, and what they waited for. */
  waits: SchedulerWait[];
  /** Conditions the run had to report rather than resolve. */
  warnings: string[];
  /** The merge order the run used, so the result is reproducible. */
  mergeOrder: string[];
  /** How many tasks the run dispatched, including tasks that later failed. */
  dispatched: number;
  /** True when a failure, a rejected verification or a merge block stopped new dispatch. */
  halted: boolean;
  /** Tasks the run selected but never dispatched, because it halted or reached its cap. */
  remaining: string[];
}

export type SchedulerWaitKind = "prerequisite" | "file-lock" | "concurrency";

export interface SchedulerWait {
  taskId: string;
  kind: SchedulerWaitKind;
  waitingFor: string[];
  reason: string;
}

export type SchedulerExecutor = (task: Task, context: SchedulerTaskContext) => Promise<void> | void;

/**
 * The verdict a verifier returns for a finished worker. `ok` is the only
 * thing the scheduler acts on: a worker whose result does not verify is never
 * recorded as complete. `approvalId` names a pending approval the worker
 * requested and stopped for, so the caller can report it as such rather than
 * as a bare incomplete.
 */
export interface SchedulerVerification {
  readonly ok: boolean;
  readonly reason: string | null;
  readonly approvalId?: string | null;
  /** The kind of approval the worker stopped for, when it stopped for one. */
  readonly approvalKind?: string | null;
  /** The resources that pending approval covers. */
  readonly approvalResources?: readonly string[];
}

/**
 * The seam that decides whether a worker actually finished its task.
 *
 * It runs after the executor returns and before the task is recorded complete,
 * and it receives the same context the executor did, so it can inspect the
 * working directory the worker wrote to.
 */
export type SchedulerTaskVerifier = (task: Task, context: SchedulerTaskContext) => Promise<SchedulerVerification> | SchedulerVerification;

export interface SchedulerOptions {
  repository?: ArtifactRepository | undefined;
  executor?: SchedulerExecutor | undefined;
  resultPath?: string | undefined;
  /** How many tasks may run at once. Out-of-range values are refused. */
  concurrency?: number | undefined;
  /** Resume from the recorded results instead of starting a new run. */
  resume?: boolean | undefined;
  /**
   * Run every task in its own copy of its repository. On by default; turning
   * it off forces serial execution, because concurrent tasks sharing one tree
   * could observe each other's edits.
   */
  isolate?: boolean | undefined;
  /**
   * The maximum number of tasks to dispatch. The run stops adding tasks once
   * the count is reached, lets the in-flight batch finish, and reports the
   * tasks it left. Must be a positive integer.
   */
  maxTasks?: number | undefined;
  /**
   * Decides whether a worker finished. When omitted, a worker that returns
   * without throwing is recorded complete, which is the behaviour every caller
   * had before the seam existed.
   */
  verify?: SchedulerTaskVerifier | undefined;
  /** The project root. Defaults to the directory the scheduler was started for. */
  rootDir?: string | undefined;
  /** The workspace to schedule against. Read from the manifest when omitted. */
  workspace?: ResolvedWorkspace | undefined;
}

interface TaskNode {
  task: Task;
  files: string[];
}

interface SchedulerValidation {
  readonly ok: boolean;
  readonly errors: readonly string[];
}

type Snapshot = Map<string, string>;

interface Outcome {
  status: SchedulerTaskStatus;
  reason: string | null;
}

interface RunningTask {
  task: Task;
  repo: ResolvedWorkspaceRepository;
  order: number;
  copyDir: string | null;
  copyParent: string | null;
  baseRevision: string;
  started: Date;
  error: string | null;
  ended: Date;
  context: SchedulerTaskContext;
  /** The verifier's verdict, or null when the run had no verifier or the executor failed. */
  verification: SchedulerVerification | null;
}

const defaultExecutor: SchedulerExecutor = () => undefined;

/**
 * Directories that are never copied into a working copy and never diffed, at
 * any depth.
 *
 * They are the tooling's caches and output trees, not project source: a task
 * that runs the tests writes them, so copying them would make two independent
 * tasks collide on the same generated file at merge-back. The Python entries
 * were added after a parallel probe blocked a clean task on a shared
 * `.pytest_cache/v/cache/lastfailed` and a `.pyc` file.
 */
const EXCLUDED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  ".sisyphus",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".tox",
  ".venv",
  "venv",
  ".coverage",
  "coverage",
  "target",
  "dist",
  "build",
]);

/**
 * Directories that are copied, so a task can read them, but never diffed or
 * merged back: the workflow state is the kernel's to write, not a task's.
 */
const UNMERGED_DIRECTORIES = new Set([".hyperflow"]);

/** Task statuses that already satisfy a dependency. */
const SATISFIED_STATUSES = new Set<Task["status"]>(["completed", "passed"]);

export async function runParallelScheduler(rootDir: string, options: SchedulerOptions = {}): Promise<SchedulerRunResult> {
  const repository = options.repository ?? new ArtifactRepository(rootDir);
  const tasksFile = await repository.readTasks();
  return scheduleTasks(
    tasksFile ?? { version: 1, tasks: [], blocked: [], completed: [] },
    repository,
    { ...options, rootDir: options.rootDir ?? rootDir }
  );
}

/**
 * Validates the task graph.
 *
 * A dependency on an unknown task and a dependency cycle are both rejected:
 * the offending identifiers are named, and the caller keeps the previous graph.
 */
export function validateTaskGraph(tasks: readonly Task[]): SchedulerValidation {
  const errors: string[] = [];
  const known = new Set(tasks.map((task) => task.id));

  for (const task of tasks) {
    for (const dependency of dependenciesOf(task)) {
      if (!known.has(dependency)) {
        errors.push(`${task.id} depends on unknown task ${dependency}`);
      }
      if (dependency === task.id) {
        errors.push(`${task.id} depends on itself`);
      }
    }
  }

  const cycle = findCycle(tasks);
  if (cycle !== null) {
    errors.push(`dependency cycle: ${cycle.join(" -> ")}`);
  }

  return { ok: errors.length === 0, errors };
}

function dependenciesOf(task: Task): string[] {
  return [...new Set([...(task.dependencies ?? []), ...(task.depends_on ?? [])])];
}

function findCycle(tasks: readonly Task[]): string[] | null {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const state = new Map<string, "visiting" | "done">();
  const stack: string[] = [];

  const visit = (id: string): string[] | null => {
    const current = state.get(id);
    if (current === "done") return null;
    if (current === "visiting") {
      const start = stack.indexOf(id);
      return [...stack.slice(start), id];
    }
    state.set(id, "visiting");
    stack.push(id);
    const task = byId.get(id);
    for (const dependency of task === undefined ? [] : dependenciesOf(task)) {
      if (!byId.has(dependency)) continue;
      const cycle = visit(dependency);
      if (cycle !== null) return cycle;
    }
    stack.pop();
    state.set(id, "done");
    return null;
  };

  for (const task of tasks) {
    const cycle = visit(task.id);
    if (cycle !== null) return cycle;
  }
  return null;
}

/**
 * Resolves the concurrency for a run.
 *
 * A value outside the permitted range is refused rather than silently
 * clamped: a run that was asked to be unbounded must not start unbounded.
 */
export function resolveConcurrency(requested: number | undefined): number {
  if (requested === undefined) return DEFAULT_CONCURRENCY;
  if (!Number.isFinite(requested) || !Number.isInteger(requested)) {
    throw new Error(
      `Concurrency must be an integer in the permitted range ${String(MIN_CONCURRENCY)}–${String(MAX_CONCURRENCY)}; received ${String(requested)}.`
    );
  }
  if (requested < MIN_CONCURRENCY || requested > MAX_CONCURRENCY) {
    throw new Error(
      `Concurrency ${String(requested)} is outside the permitted range ${String(MIN_CONCURRENCY)}–${String(MAX_CONCURRENCY)}.`
    );
  }
  return requested;
}

/**
 * Resolves the task cap. Absent means no cap. A value that is not a positive
 * integer is refused before any worker starts: a bound the caller did not mean
 * is worse than no bound.
 */
export function resolveMaxTasks(requested: number | undefined): number | null {
  if (requested === undefined) return null;
  if (!Number.isFinite(requested) || !Number.isInteger(requested) || requested < 1) {
    throw new Error(`The task cap must be a positive integer; received ${String(requested)}.`);
  }
  return requested;
}

export async function scheduleTasks(
  tasksFile: TasksFile,
  repository: ArtifactRepository,
  options: SchedulerOptions = {}
): Promise<SchedulerRunResult> {
  const concurrency = resolveConcurrency(options.concurrency);
  const maxTasks = resolveMaxTasks(options.maxTasks);
  const verifier = options.verify;
  const started = new Date();
  const warnings: string[] = [];
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const executor = options.executor ?? defaultExecutor;
  const isolate = options.isolate !== false;
  const artifactPath = options.resultPath ?? join(repository.hyperflowDir, "scheduler-results.json");

  const validation = validateTaskGraph(tasksFile.tasks);
  if (!validation.ok) {
    throw new Error(`The task graph was rejected: ${validation.errors.join("; ")}. The previous task graph is preserved.`);
  }

  // A task may only be dispatched into a repository the manifest registers.
  const workspace = options.workspace ?? (await loadWorkspace(rootDir));
  const unknownRepositories = findUnknownTaskRepositories(workspace, tasksFile.tasks);
  if (unknownRepositories.length > 0) {
    const named = unknownRepositories.map((entry) => `${entry.taskId} names unregistered repository "${entry.repository}"`);
    throw new Error(
      `The run was refused: ${named.join("; ")}. Registered repositories: ${describeWorkspaceBoundary(workspace)}.`
    );
  }
  const repoOf = (task: Task): ResolvedWorkspaceRepository => {
    const bound = repositoryForTask(workspace, task);
    // findUnknownTaskRepositories above guarantees every binding resolves.
    if (bound === null) throw new Error(`${task.id} names an unregistered repository.`);
    return bound;
  };
  const lockKey = (task: Task, file: string): string => {
    const repo = repoOf(task);
    return repo.name === workspace.primary.name ? file : `${repo.name}:${file}`;
  };

  // Completed work in the graph satisfies dependencies and is not re-run;
  // skipped work is neither run nor treated as satisfied.
  const satisfied = new Set(tasksFile.tasks.filter((task) => SATISFIED_STATUSES.has(task.status)).map((task) => task.id));
  const candidates = tasksFile.tasks.filter((task) => !SATISFIED_STATUSES.has(task.status) && task.status !== "skipped");
  const taskById = new Map(tasksFile.tasks.map((task) => [task.id, task]));

  const groups = groupTasksByFileConflicts(candidates, lockKey);
  const groupByTask = new Map<string, SchedulerGroup>();
  for (const group of groups) {
    for (const taskId of group.taskIds) groupByTask.set(taskId, group);
  }
  const groupOf = (task: Task): SchedulerGroup =>
    groupByTask.get(task.id) ?? { id: "GROUP-0000", taskIds: [task.id], files: [], serialized: true, conflicts: [] };
  const locksOf = (task: Task): string[] => normalizeFiles(task.filesLikelyTouched).map((file) => lockKey(task, file));

  const baseRevision = await workspaceRevision(workspace);

  // A graph without any dependency information is not evidence of
  // independence, so its tasks are serialized and the gap is reported. A graph
  // generated from a declared plan carries the marker, which makes an all-empty
  // graph a declaration of independence rather than an absence of data.
  const dependencyDataPresent = tasksFile.dependenciesDeclared === true || tasksFile.tasks.some((task) => dependenciesOf(task).length > 0);
  let effectiveConcurrency = concurrency;
  if (!dependencyDataPresent && candidates.length > 1) {
    effectiveConcurrency = 1;
    warnings.push("No task declares a dependency, so the run cannot derive independence; tasks were serialized.");
  }
  if (!isolate && effectiveConcurrency > 1) {
    effectiveConcurrency = 1;
    warnings.push("Isolation is off, so tasks would share one working tree; tasks were serialized.");
  }

  const previous = options.resume === true ? await readPreviousResults(artifactPath) : null;
  const previousResults = (previous?.results ?? []).filter((result) => taskById.has(result.taskId));
  // A "skipped" entry is a task an even earlier run completed.
  const completedBefore = new Set(
    previousResults.filter((result) => result.status === "completed" || result.status === "skipped").map((result) => result.taskId)
  );
  const discardedAttempts = previousResults.filter((result) => result.status === "running").map((result) => result.taskId);
  if (discardedAttempts.length > 0) {
    warnings.push(
      `Discarded the partial attempt of ${discardedAttempts.join(", ")}: it started but never recorded an outcome, so it was re-executed in a fresh copy.`
    );
  }
  const retried = previousResults
    .filter((result) => result.status === "failed" || result.status === "blocked")
    .map((result) => result.taskId);
  if (retried.length > 0) {
    warnings.push(`Re-attempted ${retried.join(", ")}, which ended failed or blocked in the previous run.`);
  }

  const outcomes = new Map<string, Outcome>();
  // Results keyed by task id, so a task can never be recorded twice.
  const results = new Map<string, SchedulerTaskResult>();
  const waits: SchedulerWait[] = [];
  const waited = new Set<string>();
  const mergeOrder: string[] = [];
  const copyParents: string[] = [];
  let executionOrder = 0;
  let batchNumber = 0;
  /** Tasks handed to the executor, including ones that later fail. */
  let dispatched = 0;
  /** Set when a failure, a rejected verification or a merge block stops new dispatch. */
  let halted = false;

  const recordWait = (task: Task, kind: SchedulerWaitKind, waitingFor: string[], reason: string): void => {
    const key = `${task.id}:${kind}`;
    if (waited.has(key)) return;
    waited.add(key);
    waits.push({ taskId: task.id, kind, waitingFor, reason });
    if (task.parallelizable) {
      warnings.push(`${task.id} is marked parallelizable but was not run concurrently: ${reason}`);
    }
  };

  const recordBlocked = (task: Task, reason: string, blockedBy: string | null): void => {
    const now = new Date().toISOString();
    outcomes.set(task.id, { status: "blocked", reason });
    results.set(task.id, {
      ...baseResult(task, groupOf(task), repoOf(task).name, ++executionOrder, 0),
      status: "blocked",
      startedAt: now,
      endedAt: now,
      reason,
      blockedBy
    });
  };

  for (const taskId of completedBefore) {
    const task = taskById.get(taskId);
    if (task === undefined || !candidates.includes(task)) continue;
    outcomes.set(taskId, { status: "completed", reason: null });
    results.set(taskId, {
      ...baseResult(task, groupOf(task), repoOf(task).name, 0, 0),
      status: "skipped",
      startedAt: started.toISOString(),
      endedAt: started.toISOString(),
      reason: "Already completed in a previous run; not repeated."
    });
  }

  const remaining = candidates.filter((task) => !completedBefore.has(task.id));

  const writeProgress = async (finished: boolean): Promise<SchedulerRunResult> => {
    const ended = new Date();
    const runResult: SchedulerRunResult = {
      version: 1,
      finished,
      startedAt: started.toISOString(),
      endedAt: ended.toISOString(),
      durationMs: ended.getTime() - started.getTime(),
      groups,
      results: [...results.values()].sort((left, right) => left.executionOrder - right.executionOrder),
      artifactPath,
      concurrency: effectiveConcurrency,
      baseRevision,
      waits,
      warnings,
      mergeOrder,
      dispatched,
      halted,
      remaining: remaining.map((task) => task.id)
    };
    await atomicWriteJson(artifactPath, runResult);
    return runResult;
  };

  /**
   * After a halt, classify the tasks that are still selected once more so a
   * dependent of a failed or blocked task is recorded as blocked and names its
   * prerequisite. Nothing is dispatched: this only reports what the failure
   * already decided.
   */
  const drainBlockedDependents = (): void => {
    let changed = true;
    while (changed) {
      changed = false;
      for (const task of [...remaining]) {
        const state = dependencyState(task, outcomes, satisfied, remaining, taskById);
        if (state.kind !== "blocked") continue;
        remove(remaining, task);
        recordBlocked(task, state.reason, state.prerequisites[0] ?? null);
        changed = true;
      }
    }
  };

  try {
    while (remaining.length > 0) {
      // 1. Classify every remaining task against its prerequisites.
      const ready: Task[] = [];
      let blockedThisRound = false;
      for (const task of [...remaining]) {
        const state = dependencyState(task, outcomes, satisfied, remaining, taskById);
        if (state.kind === "blocked") {
          remove(remaining, task);
          recordBlocked(task, state.reason, state.prerequisites[0] ?? null);
          blockedThisRound = true;
        } else if (state.kind === "waiting") {
          recordWait(task, "prerequisite", state.prerequisites, `Waiting for prerequisite ${state.prerequisites.join(", ")}.`);
        } else {
          ready.push(task);
        }
      }

      // 2. Choose a batch: ready tasks with disjoint files, up to the limit.
      const batch: Task[] = [];
      const held = new Map<string, string>();
      for (const task of ready) {
        if (maxTasks !== null && dispatched + batch.length >= maxTasks) {
          recordWait(task, "concurrency", [], `Queued: the dispatch cap of ${String(maxTasks)} was reached.`);
          continue;
        }
        const locks = locksOf(task);
        const holder = locks.map((lock) => held.get(lock)).find((id): id is string => id !== undefined);
        if (holder !== undefined) {
          recordWait(task, "file-lock", [holder], `Shares ${locks.filter((lock) => held.get(lock) === holder).join(", ")} with ${holder}, which runs first.`);
          continue;
        }
        if (batch.length >= effectiveConcurrency) {
          recordWait(task, "concurrency", [], `Queued: the concurrency limit of ${String(effectiveConcurrency)} was reached.`);
          continue;
        }
        batch.push(task);
        for (const lock of locks) held.set(lock, task.id);
      }

      if (batch.length === 0) {
        if (blockedThisRound) continue;
        // The dispatch cap stopped this round before it could start a task.
        if (maxTasks !== null && dispatched >= maxTasks) break;
        // Unreachable for a validated graph; refuse to spin rather than hang.
        for (const task of [...remaining]) {
          remove(remaining, task);
          recordBlocked(task, "The task could not be scheduled: its prerequisites never became satisfiable.", null);
        }
        break;
      }

      // 3. Run the batch, each task in a copy made from the current tree.
      batchNumber += 1;
      const repoRevisions = new Map<string, { snapshot: Snapshot; revision: string }>();
      const running: RunningTask[] = [];
      for (const task of batch) {
        remove(remaining, task);
        const repo = repoOf(task);
        let base = repoRevisions.get(repo.name);
        if (base === undefined) {
          const snapshot = isolate ? await snapshotTree(repo.absolutePath) : new Map<string, string>();
          base = { snapshot, revision: isolate ? hashSnapshot(snapshot) : baseRevision };
          repoRevisions.set(repo.name, base);
        }
        const copy = isolate ? await createWorkingCopy(repo.absolutePath, task.id) : null;
        if (copy !== null) copyParents.push(copy.parent);
        const order = ++executionOrder;
        const now = new Date();
        const context: SchedulerTaskContext = {
          groupId: groupOf(task).id,
          filesLocked: locksOf(task),
          executionOrder: order,
          conflictsWith: groupOf(task).taskIds.filter((candidate) => candidate !== task.id),
          repository: repo.name,
          workingDirectory: copy?.dir ?? repo.absolutePath,
          baseRevision: base.revision
        };
        dispatched += 1;
        running.push({
          task,
          repo,
          order,
          copyDir: copy?.dir ?? null,
          copyParent: copy?.parent ?? null,
          baseRevision: base.revision,
          started: now,
          error: null,
          ended: now,
          context,
          verification: null
        });
        outcomes.set(task.id, { status: "running", reason: null });
        results.set(task.id, {
          ...baseResult(task, groupOf(task), repo.name, order, batchNumber),
          status: "running",
          startedAt: now.toISOString(),
          endedAt: now.toISOString()
        });
      }
      // Record the in-flight tasks before they run, so an interruption is visible on resume.
      await writeProgress(false);

      await Promise.all(
        running.map(async (entry) => {
          try {
            // Promise.resolve().then also captures an executor that throws synchronously.
            await Promise.resolve().then(() => executor(entry.task, entry.context));
            if (verifier !== undefined) {
              entry.verification = await Promise.resolve().then(() => verifier(entry.task, entry.context));
            }
          } catch (error: unknown) {
            entry.error = errorMessage(error);
          }
          entry.ended = new Date();
        })
      );

      // 4. Merge back by task identifier, never by completion time.
      const merged = new Map<string, { live: Snapshot; mergedBy: Map<string, string> }>();
      for (const entry of [...running].sort((left, right) => left.task.id.localeCompare(right.task.id))) {
        const result = results.get(entry.task.id);
        if (result === undefined) continue;
        result.endedAt = entry.ended.toISOString();
        result.durationMs = entry.ended.getTime() - entry.started.getTime();

        if (entry.error !== null) {
          result.status = "failed";
          result.error = entry.error;
          result.reason = entry.error;
          outcomes.set(entry.task.id, { status: "failed", reason: entry.error });
          halted = true;
          continue;
        }

        if (entry.verification !== null) {
          result.verified = entry.verification.ok;
          result.approvalId = entry.verification.approvalId ?? null;
          result.approvalKind = entry.verification.approvalKind ?? null;
          result.approvalResources = [...(entry.verification.approvalResources ?? [])];
          if (!entry.verification.ok) {
            // A worker that did not finish is not a completed task, whatever it
            // wrote. The copy stays on disk so the partial work is not lost.
            result.status = "blocked";
            result.reason = entry.verification.reason ?? `${entry.task.id} did not verify as complete.`;
            result.preservedCopy = entry.copyDir;
            if (entry.copyParent !== null && entry.copyDir !== null) remove(copyParents, entry.copyParent);
            outcomes.set(entry.task.id, { status: "blocked", reason: result.reason });
            halted = true;
            continue;
          }
        }

        if (entry.copyDir === null) {
          result.status = "completed";
          outcomes.set(entry.task.id, { status: "completed", reason: null });
          continue;
        }

        const base = repoRevisions.get(entry.repo.name)?.snapshot ?? new Map<string, string>();
        let target = merged.get(entry.repo.name);
        if (target === undefined) {
          target = { live: new Map(base), mergedBy: new Map() };
          merged.set(entry.repo.name, target);
        }
        const merge = await mergeCopy(entry, base, target, nestedRepositories(workspace, entry.repo));
        result.changedFiles = merge.changed;
        if (merge.blocked !== null) {
          result.status = "blocked";
          result.reason = merge.blocked.reason;
          result.blockedBy = merge.blocked.blockedBy;
          result.preservedCopy = entry.copyDir;
          // The copy stays on disk so the blocked task's work is not lost.
          if (entry.copyParent !== null) remove(copyParents, entry.copyParent);
          outcomes.set(entry.task.id, { status: "blocked", reason: merge.blocked.reason });
          halted = true;
          continue;
        }
        result.status = "completed";
        mergeOrder.push(entry.task.id);
        outcomes.set(entry.task.id, { status: "completed", reason: null });
      }

      await writeProgress(false);

      if (halted) {
        drainBlockedDependents();
        await writeProgress(false);
        break;
      }
      if (maxTasks !== null && dispatched >= maxTasks) break;
    }
  } finally {
    for (const parent of copyParents) {
      await rm(parent, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  await updateMetrics(repository, [...results.values()]);
  return writeProgress(true);
}

type DependencyState =
  | { kind: "ready" }
  | { kind: "waiting"; prerequisites: string[] }
  | { kind: "blocked"; prerequisites: string[]; reason: string };

/**
 * Classifies a task against its prerequisites. A prerequisite is satisfied when
 * the graph records it complete or this run completed it; it is pending while
 * it is still scheduled; anything else — failed, blocked, skipped, or left
 * outside the run — blocks the dependent and is named.
 */
function dependencyState(
  task: Task,
  outcomes: ReadonlyMap<string, Outcome>,
  satisfied: ReadonlySet<string>,
  remaining: readonly Task[],
  taskById: ReadonlyMap<string, Task>
): DependencyState {
  const failed: string[] = [];
  const pending: string[] = [];
  for (const dependency of dependenciesOf(task)) {
    if (satisfied.has(dependency)) continue;
    const outcome = outcomes.get(dependency);
    if (outcome?.status === "completed") continue;
    if (outcome === undefined && remaining.some((candidate) => candidate.id === dependency)) {
      pending.push(dependency);
      continue;
    }
    if (outcome?.status === "running") {
      pending.push(dependency);
      continue;
    }
    failed.push(dependency);
  }
  if (failed.length > 0) {
    const described = failed.map((dependency) => {
      const outcome = outcomes.get(dependency);
      const status = outcome?.status ?? taskById.get(dependency)?.status ?? "unknown";
      return `${dependency} (${status})`;
    });
    return {
      kind: "blocked",
      prerequisites: failed,
      reason: `Blocked by prerequisite ${described.join(", ")}, which did not complete successfully.`
    };
  }
  return pending.length > 0 ? { kind: "waiting", prerequisites: pending } : { kind: "ready" };
}

interface MergeOutcome {
  changed: string[];
  blocked: { reason: string; blockedBy: string | null } | null;
}

/**
 * Merges one task's copy into its repository. The whole change set is checked
 * before anything is written, so a conflicted task never leaves half its work
 * in the tree.
 */
async function mergeCopy(
  entry: RunningTask,
  base: Snapshot,
  target: { live: Snapshot; mergedBy: Map<string, string> },
  nested: readonly string[]
): Promise<MergeOutcome> {
  const copyDir = entry.copyDir;
  if (copyDir === null) return { changed: [], blocked: null };
  const copySnapshot = await snapshotTree(copyDir);
  const changed = diffSnapshots(base, copySnapshot);

  const outside = changed.filter((file) => nested.some((prefix) => file === prefix || file.startsWith(`${prefix}/`)));
  if (outside.length > 0) {
    return {
      changed,
      blocked: {
        reason: `Changed files of another registered repository (${outside.join(", ")}); a task may only modify ${entry.repo.name}.`,
        blockedBy: null
      }
    };
  }

  const conflicting = changed.filter((file) => target.live.get(file) !== base.get(file));
  if (conflicting.length > 0) {
    const blocker = conflicting.map((file) => target.mergedBy.get(file)).find((id): id is string => id !== undefined) ?? null;
    return {
      changed,
      blocked: {
        reason: `Merge conflict on ${conflicting.join(", ")}${blocker === null ? "" : `, already changed by ${blocker}`}.`,
        blockedBy: blocker
      }
    };
  }

  for (const file of changed) {
    const destination = join(entry.repo.absolutePath, ...file.split("/"));
    const copyHash = copySnapshot.get(file);
    if (copyHash === undefined) {
      await rm(destination, { force: true });
      target.live.delete(file);
    } else {
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(join(copyDir, ...file.split("/")), destination);
      target.live.set(file, copyHash);
    }
    target.mergedBy.set(file, entry.task.id);
  }
  return { changed, blocked: null };
}

/** Registered repositories that live inside `repo`, as paths relative to it. */
function nestedRepositories(workspace: ResolvedWorkspace, repo: ResolvedWorkspaceRepository): string[] {
  return workspace.repositories
    .filter((other) => other.name !== repo.name)
    .map((other) => relative(repo.absolutePath, other.absolutePath))
    .filter((rel) => rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
    .map((rel) => rel.split(sep).join("/"));
}

async function workspaceRevision(workspace: ResolvedWorkspace): Promise<string> {
  const hash = createHash("sha256");
  for (const repo of [...workspace.repositories].sort((left, right) => left.name.localeCompare(right.name))) {
    hash.update(`${repo.name}:${hashSnapshot(await snapshotTree(repo.absolutePath))}\n`);
  }
  return hash.digest("hex");
}

function baseResult(
  task: Task,
  group: SchedulerGroup,
  repository: string,
  order: number,
  batch: number
): Omit<SchedulerTaskResult, "status" | "startedAt" | "endedAt"> {
  return {
    taskId: task.id,
    groupId: group.id,
    repository,
    durationMs: 0,
    executionOrder: order,
    batch,
    filesLocked: normalizeFiles(task.filesLikelyTouched),
    conflictsWith: group.taskIds.filter((candidate) => candidate !== task.id),
    error: null,
    reason: null,
    verified: null,
    approvalId: null,
    approvalKind: null,
    approvalResources: [],
    changedFiles: [],
    blockedBy: null,
    preservedCopy: null
  };
}

async function readPreviousResults(artifactPath: string): Promise<SchedulerRunResult | null> {
  try {
    return JSON.parse(await readFile(artifactPath, "utf8")) as SchedulerRunResult;
  } catch {
    return null;
  }
}

async function updateMetrics(repository: ArtifactRepository, results: readonly SchedulerTaskResult[]): Promise<void> {
  const state = await repository.readState();
  if (state === null) return;
  const completed = results.filter((result) => result.status === "completed").length;
  const failed = results.filter((result) => result.status === "failed").length;
  const blocked = results.filter((result) => result.status === "blocked").length;
  await repository.writeState({
    ...state,
    updatedAt: new Date().toISOString(),
    metrics: {
      ...state.metrics,
      tasksCompleted: state.metrics.tasksCompleted + completed,
      tasksFailed: (state.metrics.tasksFailed ?? 0) + failed,
      tasksBlocked: (state.metrics.tasksBlocked ?? 0) + blocked
    }
  });
}

/**
 * Groups tasks whose expected files overlap. `lockKey` lets a workspace keep
 * same-named files in different repositories apart; by default a file path is
 * its own key.
 */
export function groupTasksByFileConflicts(
  tasks: Task[],
  lockKey: (task: Task, file: string) => string = (_task, file) => file
): SchedulerGroup[] {
  const nodes = tasks.map((task) => ({ task, files: normalizeFiles(task.filesLikelyTouched).map((file) => lockKey(task, file)) }));
  const visited = new Set<string>();
  const groups: SchedulerGroup[] = [];

  for (const node of nodes) {
    if (visited.has(node.task.id)) {
      continue;
    }

    const component = collectConflictComponent(node, nodes, visited);
    const taskIds = component.map((entry) => entry.task.id);
    const files = uniqueSorted(component.flatMap((entry) => entry.files));
    const conflicts = buildConflicts(component);

    groups.push({
      id: `GROUP-${String(groups.length + 1).padStart(4, "0")}`,
      taskIds,
      files,
      serialized: taskIds.length > 1 && conflicts.length > 0,
      conflicts
    });
  }

  return groups;
}

function collectConflictComponent(start: TaskNode, nodes: TaskNode[], visited: Set<string>): TaskNode[] {
  const component: TaskNode[] = [];
  const queue: TaskNode[] = [start];
  visited.add(start.task.id);

  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    if (current === undefined) {
      continue;
    }

    component.push(current);

    for (const candidate of nodes) {
      if (visited.has(candidate.task.id) || !shareAnyFile(current.files, candidate.files)) {
        continue;
      }

      visited.add(candidate.task.id);
      queue.push(candidate);
    }
  }

  return component;
}

function buildConflicts(component: TaskNode[]): SchedulerConflict[] {
  return component.flatMap((node, index) => {
    const files = uniqueSorted(
      component
        .filter((_candidate, candidateIndex) => candidateIndex !== index)
        .flatMap((candidate) => intersection(node.files, candidate.files))
    );

    return files.length === 0 ? [] : [{ taskId: node.task.id, files }];
  });
}

async function createWorkingCopy(repoDir: string, taskId: string): Promise<{ dir: string; parent: string }> {
  const parent = await mkdtemp(join(tmpdir(), "hyperflow-task-"));
  const dir = join(parent, taskId);
  await cp(repoDir, dir, { recursive: true, filter: (source) => !isExcluded(source, repoDir) });
  // A task needs the project's dependencies to run anything, but copying
  // `node_modules` for every task would dwarf the work. The copy borrows the
  // original tree read-only instead: a symlink resolves exactly as the real
  // directory would, and the merge-back never diffs it.
  for (const dependency of DEPENDENCY_DIRECTORIES) {
    const source = join(repoDir, dependency);
    if (await exists(source)) {
      await symlink(source, join(dir, dependency), "dir").catch(() => undefined);
    }
  }
  return { dir, parent };
}

/**
 * Excluded from the copy, but linked back in: a task that cannot resolve its
 * own package cannot load the project-local plugin or run the project's tools,
 * and the isolated copy would be a worse environment than the real project.
 */
const DEPENDENCY_DIRECTORIES = ["node_modules"] as const;

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function isExcluded(source: string, rootDir: string): boolean {
  const relativePath = relative(rootDir, source);
  if (relativePath === "") return false;
  return relativePath.split(sep).some((segment) => EXCLUDED_DIRECTORIES.has(segment));
}

/** Content hashes of every mergeable file under `rootDir`, keyed by forward-slash relative path. */
async function snapshotTree(rootDir: string): Promise<Snapshot> {
  const snapshot: Snapshot = new Map();
  await collectFiles(rootDir, rootDir, snapshot);
  return snapshot;
}

async function collectFiles(rootDir: string, directory: string, snapshot: Snapshot): Promise<void> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const absolute = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRECTORIES.has(entry.name) || UNMERGED_DIRECTORIES.has(entry.name)) continue;
      await collectFiles(rootDir, absolute, snapshot);
      continue;
    }
    if (!entry.isFile()) continue;
    const relativePath = relative(rootDir, absolute).split(sep).join("/");
    snapshot.set(relativePath, await hashFile(absolute));
  }
}

async function hashFile(path: string): Promise<string> {
  try {
    const content = await readFile(path);
    return createHash("sha256").update(content).digest("hex");
  } catch {
    return "";
  }
}

function hashSnapshot(snapshot: Snapshot): string {
  const hash = createHash("sha256");
  for (const key of [...snapshot.keys()].sort()) {
    hash.update(`${key}:${snapshot.get(key) ?? ""}\n`);
  }
  return hash.digest("hex");
}

function diffSnapshots(base: Snapshot, changed: Snapshot): string[] {
  const files = new Set([...base.keys(), ...changed.keys()]);
  const differences: string[] = [];
  for (const file of [...files].sort()) {
    if (base.get(file) !== changed.get(file)) differences.push(file);
  }
  return differences;
}

function remove<T>(list: T[], item: T): void {
  const index = list.indexOf(item);
  if (index >= 0) list.splice(index, 1);
}

function shareAnyFile(left: string[], right: string[]): boolean {
  const rightFiles = new Set(right);
  return left.some((file) => rightFiles.has(file));
}

function intersection(left: string[], right: string[]): string[] {
  const rightFiles = new Set(right);
  return left.filter((file) => rightFiles.has(file));
}

function normalizeFiles(files: string[]): string[] {
  return uniqueSorted(files.map((file) => file.trim().replaceAll("\\", "/")).filter((file) => file.length > 0));
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
