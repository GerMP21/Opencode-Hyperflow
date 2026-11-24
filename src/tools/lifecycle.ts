import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { ArtifactRepository, atomicWriteJson } from "../core/artifacts/index.js";
import { type Task } from "../core/schemas/index.js";
import { WorkflowKernel } from "../core/workflow/index.js";
import { hf_has_approval } from "./approvals.js";
import { hf_compact_context, type CompactContextResult } from "./context.js";
import { REPAIR_ATTEMPT_LIMIT } from "./implementation.js";
import {
  hf_generate_test_command,
  hf_parse_failures,
  hf_run_tests,
  type ParsedFailures,
  type TestRunResult,
} from "./testing.js";

/**
 * Task lifecycle tools.
 *
 * The implementation of a task is a red-green-repair loop driven by the host's
 * model: the model writes the test, then the implementation, between calls.
 * These three tools make that loop explicit and enforceable:
 *
 *   1. `hf_begin_task`    — starts the task and proves the test is RED.
 *   2. `hf_record_attempt` — records one repair attempt and its failure.
 *   3. `hf_complete_task` — finishes the task when the test is GREEN.
 *
 * The first tool refuses to start when the targeted test already passes, and
 * the second stops after a bounded number of failed attempts. A refusal is a
 * refusal: the red check runs before the workflow moves, so a task that cannot
 * start leaves the phase, the task status and the evidence exactly as they
 * were, and an attempt past the budget is refused without running the tests.
 *
 * The workflow phase is only ever changed through the workflow kernel.
 */

export interface BeginTaskOptions {
  targetDir: string;
  taskId?: string;
  relatedCommand?: string | null;
}

export interface BeginTaskResult {
  ok: boolean;
  blocked: boolean;
  task: Task;
  context: CompactContextResult;
  testCommand: string;
  red: TestRunResult | null;
  message: string;
}

export interface RecordAttemptOptions {
  targetDir: string;
  taskId?: string | undefined;
  changedFiles?: string[] | undefined;
  summary?: string | null | undefined;
}

export interface AttemptRecord {
  attempt: number;
  changedFiles: string[];
  summary: string | null;
  test: TestRunResult;
  failure: ParsedFailures | null;
}

export interface RecordAttemptResult {
  ok: boolean;
  blocked: boolean;
  task: Task;
  attempt: number;
  remainingAttempts: number;
  test: TestRunResult;
  failure: ParsedFailures | null;
  message: string;
}

export interface CompleteTaskOptions {
  targetDir: string;
  taskId?: string;
  relatedCommand?: string | null;
}

export interface CompleteTaskResult {
  ok: boolean;
  blocked: boolean;
  task: Task;
  test: TestRunResult | null;
  related: TestRunResult | null;
  evidencePath: string | null;
  message: string;
}

export interface TaskEvidence {
  taskId: string;
  testCommand: string;
  red: TestRunResult | null;
  attempts: AttemptRecord[];
  changedFiles: string[];
  evidencePath: string;
}

export async function hf_begin_task(options: BeginTaskOptions): Promise<BeginTaskResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const tasksFile = await repository.readTasks();
  if (tasksFile === null) throw new Error("Cannot begin a task: no tasks.json found. Run /hf-tasks first.");

  const task = resolveTask(tasksFile.tasks, options.taskId);
  validateImplementationPreconditions(task);

  const command = await hf_generate_test_command({ targetDir: root, task });
  if (!command.ok || command.command === null) throw new Error(command.reason);
  const context = await hf_compact_context({ targetDir: root, taskId: task.id, phase: "IMPLEMENTING" });

  // Prove RED before touching any state, so a refusal changes nothing.
  const red = task.type === "scaffolding" ? null : await hf_run_tests({ targetDir: root, command: command.command });
  if (red?.ok === true) {
    return {
      ok: false,
      blocked: false,
      task,
      context,
      testCommand: command.command,
      red,
      message:
        `${task.id} was not started: the targeted test already passes. Write a failing test that expresses the ` +
        `expected behaviour first — implementation starts from red, not from green.`,
    };
  }

  const kernel = new WorkflowKernel(root, { repository });
  const transition = await kernel.execute(
    { command: "implement.begin", targetPhase: "IMPLEMENTING", operations: ["edit-app-code"], taskId: task.id },
    (state) => ({ state: { ...state, currentTaskId: task.id } }),
  );
  if (!transition.ok) {
    return {
      ok: false,
      blocked: true,
      task,
      context,
      testCommand: command.command,
      red,
      message: `Cannot start ${task.id}: ${transition.blockers.map((blocker) => blocker.message).join(" ")}`,
    };
  }

  await repository.writeTasks({
    ...tasksFile,
    tasks: tasksFile.tasks.map((candidate) => (candidate.id === task.id ? { ...candidate, status: "in_progress" } : candidate)),
  });
  await writeEvidence(root, { taskId: task.id, testCommand: command.command, red, attempts: [], changedFiles: [], evidencePath: "" });

  return {
    ok: true,
    blocked: false,
    task: { ...task, status: "in_progress" },
    context,
    testCommand: command.command,
    red,
    message:
      red === null
        ? `${task.id} started. Scaffolding tasks have no red test to produce.`
        : `${task.id} started with a failing test. Implement the change, then call hf_record_attempt.`,
  };
}

export async function hf_record_attempt(options: RecordAttemptOptions): Promise<RecordAttemptResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const tasksFile = await repository.readTasks();
  if (tasksFile === null) throw new Error("Cannot record an attempt: no tasks.json found.");

  const task = resolveTask(tasksFile.tasks, options.taskId);
  const evidence = await readImplementationEvidence(root, task.id);
  const testCommand = evidence?.testCommand ?? (await hf_generate_test_command({ targetDir: root, task })).command;
  if (testCommand === null || testCommand === undefined) throw new Error("No test command is configured for this task.");

  const previousAttempts = evidence?.attempts ?? [];
  const lastAttempt = previousAttempts.at(-1);
  if (previousAttempts.length >= REPAIR_ATTEMPT_LIMIT && lastAttempt !== undefined && !lastAttempt.test.ok) {
    // The budget is spent: another attempt needs the user, not another run.
    return {
      ok: false,
      blocked: true,
      task: { ...task, status: "blocked" },
      attempt: previousAttempts.length,
      remainingAttempts: 0,
      test: lastAttempt.test,
      failure: lastAttempt.failure,
      message:
        `${task.id} has used all ${String(REPAIR_ATTEMPT_LIMIT)} repair attempts; no further attempt was run. ` +
        `Re-plan the task or ask the user before trying again.`,
    };
  }

  const test = await hf_run_tests({ targetDir: root, command: testCommand });
  const failure = test.ok ? null : hf_parse_failures(test);
  const attempt = previousAttempts.length + 1;
  const record: AttemptRecord = {
    attempt,
    changedFiles: options.changedFiles ?? [],
    summary: options.summary ?? null,
    test,
    failure,
  };

  const attempts = [...(evidence?.attempts ?? []), record];
  const changedFiles = [...new Set([...(evidence?.changedFiles ?? []), ...record.changedFiles])];
  await writeEvidence(root, {
    taskId: task.id,
    testCommand,
    red: evidence?.red ?? null,
    attempts,
    changedFiles,
    evidencePath: evidence?.evidencePath ?? "",
  });

  if (test.ok) {
    return {
      ok: true,
      blocked: false,
      task,
      attempt,
      remainingAttempts: Math.max(0, REPAIR_ATTEMPT_LIMIT - attempts.length),
      test,
      failure: null,
      message: `${task.id} attempt ${attempt} is green. Call hf_complete_task to finish the task.`,
    };
  }

  const remainingAttempts = REPAIR_ATTEMPT_LIMIT - attempts.length;
  if (remainingAttempts <= 0) {
    await markBlocked(root, task, failure ?? hf_parse_failures("Repair attempt budget exhausted."), attempts.length);
    return {
      ok: false,
      blocked: true,
      task: { ...task, status: "blocked" },
      attempt,
      remainingAttempts: 0,
      test,
      failure,
      message: `${task.id} is blocked after ${String(attempts.length)} failed attempts. The repair budget is exhausted.`,
    };
  }

  return {
    ok: false,
    blocked: false,
    task,
    attempt,
    remainingAttempts,
    test,
    failure,
    message: `${task.id} attempt ${attempt} failed. ${String(remainingAttempts)} attempt(s) remain.`,
  };
}

export async function hf_complete_task(options: CompleteTaskOptions): Promise<CompleteTaskResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const tasksFile = await repository.readTasks();
  if (tasksFile === null) throw new Error("Cannot complete a task: no tasks.json found.");

  const task = resolveTask(tasksFile.tasks, options.taskId);
  const evidence = await readImplementationEvidence(root, task.id);
  const testCommand = evidence?.testCommand ?? (await hf_generate_test_command({ targetDir: root, task })).command;
  if (testCommand === null || testCommand === undefined) throw new Error("No test command is configured for this task.");

  const test = await hf_run_tests({ targetDir: root, command: testCommand });
  if (!test.ok) {
    const failure = hf_parse_failures(test);
    await markBlocked(root, task, failure, evidence?.attempts.length ?? 0);
    return {
      ok: false,
      blocked: true,
      task: { ...task, status: "blocked" },
      test,
      related: null,
      evidencePath: evidence?.evidencePath ?? null,
      message: `${task.id} cannot be completed: the targeted test is still failing.`,
    };
  }

  const related =
    options.relatedCommand === null || options.relatedCommand === undefined || options.relatedCommand.trim() === ""
      ? null
      : await hf_run_tests({ targetDir: root, command: options.relatedCommand });
  if (related !== null && !related.ok) {
    const failure = hf_parse_failures(related);
    await markBlocked(root, task, failure, evidence?.attempts.length ?? 0);
    return {
      ok: false,
      blocked: true,
      task: { ...task, status: "blocked" },
      test,
      related,
      evidencePath: evidence?.evidencePath ?? null,
      message: `${task.id} targeted tests pass, but the related suite fails.`,
    };
  }

  const current = await repository.readTasks();
  if (current === null) throw new Error("Cannot update task status: tasks.json disappeared.");

  // A refactor whose behaviour change no approval covers must not complete.
  // The kernel refuses this too, but the command path reaches this tool
  // directly, so the check is made here as well — per behaviour, against the
  // recorded grants, and before the task is marked as passed.
  const driftRefusal = await refuseUnapprovedDrift(root, repository);
  if (driftRefusal !== null) {
    return {
      ok: false,
      blocked: true,
      task,
      test,
      related,
      evidencePath: evidence?.evidencePath ?? null,
      message: driftRefusal
    };
  }

  // The kernel's verdict decides whether the task may be completed. It runs
  // before the task status is written, so a refusal leaves the task unfinished
  // rather than recording a success the workflow refused.
  const kernel = new WorkflowKernel(root, { repository });
  const transition = await kernel.execute(
    { command: "implement.complete", targetPhase: "IMPLEMENTED", operations: ["edit-app-code"], taskId: task.id },
    (state) => ({
      state: {
        ...state,
        currentTaskId: task.id,
        metrics: {
          ...state.metrics,
          tasksCompleted: state.metrics.tasksCompleted + 1,
          repairLoops: state.metrics.repairLoops + (evidence?.attempts.length ?? 0),
        },
      },
    }),
  );
  if (!transition.ok) {
    return {
      ok: false,
      blocked: true,
      task,
      test,
      related,
      evidencePath: evidence?.evidencePath ?? null,
      message: `${task.id} cannot be completed: ${transition.blockers.map((blocker) => blocker.message).join(" ")}`
    };
  }

  await repository.writeTasks({
    ...current,
    completed: [...new Set([...current.completed, task.id])],
    blocked: current.blocked.filter((id) => id !== task.id),
    // The files the attempts changed are recorded on the task, so the change
    // is traceable from the code back to the spec-linked task (spec drift).
    tasks: current.tasks.map((candidate) =>
      candidate.id === task.id
        ? { ...candidate, status: "passed", files: [...new Set([...candidate.files, ...(evidence?.changedFiles ?? [])])] }
        : candidate,
    ),
  });

  const written = await writeEvidence(root, {
    taskId: task.id,
    testCommand,
    red: evidence?.red ?? null,
    attempts: evidence?.attempts ?? [],
    changedFiles: evidence?.changedFiles ?? [],
    evidencePath: evidence?.evidencePath ?? "",
  });

  return {
    ok: true,
    blocked: false,
    task: { ...task, status: "passed" },
    test,
    related,
    evidencePath: written.evidencePath,
    message: `${task.id} passed. Evidence: ${written.evidencePath}`,
  };
}

/**
 * A refactor that recorded behaviour drift may only complete once every
 * changed behaviour is named by an approved `refactor-behavior-change` grant.
 * The kernel refuses a drift it considers uncovered, but the command path
 * reaches this tool directly, so the same verdict is reached here — per
 * behaviour, against the recorded grants, and before the task is written.
 */
async function refuseUnapprovedDrift(root: string, repository: ArtifactRepository): Promise<string | null> {
  const state = await repository.readState();
  const active = state?.activeChange;
  if (active === undefined || active.mode !== "refactor") return null;

  const unapproved = active.precondition.unapprovedBehaviors ?? [];
  if (unapproved.length === 0) return null;

  const uncovered: string[] = [];
  for (const behavior of unapproved) {
    const grant = await hf_has_approval({ targetDir: root, kind: "refactor-behavior-change", resource: behavior });
    if (!grant.allowed) uncovered.push(behavior);
  }
  if (uncovered.length === 0) return null;

  return (
    `Refactor ${active.specId} cannot complete: behavior drift is not covered by a refactor-behavior-change ` +
    `approval: ${uncovered.join(", ")}. Record an approval naming each changed behavior, then retry.`
  );
}

async function markBlocked(root: string, task: Task, failure: ParsedFailures, attempts: number): Promise<void> {
  const repository = new ArtifactRepository(root);
  const tasksFile = await repository.readTasks();
  if (tasksFile === null) return;
  await repository.writeTasks({
    ...tasksFile,
    blocked: [...new Set([...tasksFile.blocked, task.id])],
    tasks: tasksFile.tasks.map((candidate) => (candidate.id === task.id ? { ...candidate, status: "blocked" } : candidate)),
  });

  const kernel = new WorkflowKernel(root, { repository });
  await kernel.execute(
    { command: "implement.blocked", targetPhase: "BLOCKED", operations: ["edit-app-code"], taskId: task.id },
    (state) => ({
      state: {
        ...state,
        currentTaskId: task.id,
        metrics: { ...state.metrics, repairLoops: state.metrics.repairLoops + attempts },
      },
    }),
  );

  const directory = join(root, ".hyperflow", "verification");
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, `${task.id}-failure-summary.md`), `# ${task.id} failure summary\n\n${failure.summary}\n`, "utf8");
}

function evidencePath(root: string, taskId: string): string {
  return join(root, ".hyperflow", "verification", `${taskId}-implementation.json`);
}

async function writeEvidence(root: string, evidence: TaskEvidence): Promise<TaskEvidence> {
  const path = evidencePath(root, evidence.taskId);
  const withPath = { ...evidence, evidencePath: path };
  await mkdir(join(root, ".hyperflow", "verification"), { recursive: true });
  await atomicWriteJson(path, withPath);
  return withPath;
}

/**
 * Reads the implementation evidence a task recorded. The file is written by
 * `hf_begin_task`, `hf_record_attempt` and `hf_complete_task`; a caller that
 * needs to decide whether a task is really done reads it rather than trusting
 * the task status alone.
 */
export async function readImplementationEvidence(root: string, taskId: string): Promise<TaskEvidence | null> {
  const path = evidencePath(root, taskId);
  try {
    const { readFile } = await import("node:fs/promises");
    const raw = await readFile(path, "utf8");
    return JSON.parse(raw) as TaskEvidence;
  } catch {
    return null;
  }
}

function resolveTask(tasks: readonly Task[], taskId: string | undefined): Task {
  const task =
    taskId === undefined || taskId === "next"
      ? tasks.find((candidate) => candidate.status === "pending" || candidate.status === "in_progress")
      : tasks.find((candidate) => candidate.id === taskId);
  if (task === undefined) {
    throw new Error(taskId === undefined || taskId === "next" ? "No pending task is available." : `Task not found: ${taskId}`);
  }
  return task;
}

function validateImplementationPreconditions(task: Task): void {
  if (task.type !== "scaffolding" && task.expectedTests.length === 0) {
    throw new Error(`${task.id} cannot be implemented without expected test expectations.`);
  }
  if (task.type !== "scaffolding" && task.specIds.length === 0 && task.decisionIds.length === 0) {
    throw new Error(`${task.id} cannot mutate app code without linked specs or decisions.`);
  }
}
