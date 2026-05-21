import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { ArtifactRepository, atomicWriteJson } from "../core/artifacts/index.js";
import type { Task } from "../core/schemas/index.js";
import { hf_compact_context, type CompactContextResult } from "./context.js";
import { hf_generate_test_command, hf_parse_failures, hf_run_tests, type ParsedFailures, type TestRunResult } from "./testing.js";

export const REPAIR_ATTEMPT_LIMIT = 3;

export interface ImplementTaskOptions {
  targetDir: string;
  taskId?: string;
  ensureFailingTest?: (context: ImplementTaskContext) => Promise<ImplementationStepResult> | ImplementationStepResult;
  applyImplementation?: (context: ImplementTaskContext, attempt: number, previousFailure: ParsedFailures | null) => Promise<ImplementationStepResult> | ImplementationStepResult;
  relatedCommand?: string | null;
}

export interface ImplementTaskContext {
  targetDir: string;
  task: Task;
  context: CompactContextResult;
  testCommand: string;
}

export interface ImplementationStepResult {
  ok: boolean;
  changedFiles?: string[];
  summary?: string;
}

export interface ImplementationEvidence {
  taskId: string;
  testCommand: string;
  red: TestRunResult | null;
  green: TestRunResult | null;
  related: TestRunResult | null;
  attempts: Array<{ attempt: number; patch: ImplementationStepResult; test: TestRunResult; failure: ParsedFailures | null }>;
  failure: ParsedFailures | null;
  changedFiles: string[];
  evidencePath: string;
}

export interface ImplementTaskResult {
  ok: boolean;
  blocked: boolean;
  task: Task;
  context: CompactContextResult;
  evidence: ImplementationEvidence;
  message: string;
}

export async function hf_implement_task(options: ImplementTaskOptions): Promise<ImplementTaskResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const tasksFile = await repository.readTasks();
  if (tasksFile === null) throw new Error("Cannot implement: no tasks.json found. Run hf-tasks first.");
  const task = resolveTask(tasksFile.tasks, options.taskId);
  validateImplementationPreconditions(task);
  const command = await hf_generate_test_command({ targetDir: root, task });
  if (!command.ok || command.command === null) throw new Error(command.reason);
  const context = await hf_compact_context({ targetDir: root, taskId: task.id, phase: "IMPLEMENTING" });
  const implementationContext: ImplementTaskContext = { targetDir: root, task, context, testCommand: command.command };

  await repository.writeTasks({ ...tasksFile, tasks: tasksFile.tasks.map((candidate) => candidate.id === task.id ? { ...candidate, status: "in_progress" } : candidate) });
  if (task.type !== "scaffolding") {
    await options.ensureFailingTest?.(implementationContext);
  }
  const red = task.type === "scaffolding" ? null : await hf_run_tests({ targetDir: root, command: command.command });
  if (task.type !== "scaffolding" && red?.ok === true) {
    return markBlocked(root, task, context, command.command, red, [], hf_parse_failures("Expected a failing red test before implementation, but targeted tests passed."));
  }

  const attempts: ImplementationEvidence["attempts"] = [];
  const changedFiles = new Set<string>();
  let previousFailure = red === null ? null : hf_parse_failures(red);
  for (let attempt = 1; attempt <= REPAIR_ATTEMPT_LIMIT; attempt += 1) {
    const patch = await options.applyImplementation?.(implementationContext, attempt, previousFailure) ?? { ok: false, summary: "No implementation patch provider is configured for this MVP shell." };
    for (const file of patch.changedFiles ?? []) changedFiles.add(file);
    const test = await hf_run_tests({ targetDir: root, command: command.command });
    const failure = test.ok ? null : hf_parse_failures(test);
    attempts.push({ attempt, patch, test, failure });
    if (test.ok) {
      const related = options.relatedCommand === null ? null : await runRelatedTests(root, options.relatedCommand ?? command.command, command.command);
      if (related !== null && !related.ok) {
        previousFailure = hf_parse_failures(related);
        continue;
      }
      return markPassed(root, task, context, command.command, red, attempts, related, [...changedFiles]);
    }
    previousFailure = failure;
  }

  return markBlocked(root, task, context, command.command, red, attempts, previousFailure ?? hf_parse_failures("Implementation repair cap reached without a passing test run."));
}

async function markPassed(root: string, task: Task, context: CompactContextResult, testCommand: string, red: TestRunResult | null, attempts: ImplementationEvidence["attempts"], related: TestRunResult | null, changedFiles: string[]): Promise<ImplementTaskResult> {
  const repository = new ArtifactRepository(root);
  const tasksFile = await repository.readTasks();
  if (tasksFile === null) throw new Error("Cannot update task status: tasks.json disappeared.");
  const completed = [...new Set([...tasksFile.completed, task.id])];
  await repository.writeTasks({ ...tasksFile, completed, blocked: tasksFile.blocked.filter((id) => id !== task.id), tasks: tasksFile.tasks.map((candidate) => candidate.id === task.id ? { ...candidate, status: "passed" } : candidate) });
  const state = await repository.readState();
  if (state !== null) await repository.writeState({ ...state, phase: "IMPLEMENTED", currentTaskId: task.id, updatedAt: new Date().toISOString(), metrics: { ...state.metrics, tasksCompleted: state.metrics.tasksCompleted + 1, repairLoops: state.metrics.repairLoops + attempts.length } });
  const evidence = await writeEvidence(root, { taskId: task.id, testCommand, red, green: attempts.at(-1)?.test ?? null, related, attempts, failure: null, changedFiles, evidencePath: "" });
  return { ok: true, blocked: false, task: { ...task, status: "passed" }, context, evidence, message: `${task.id} passed after ${attempts.length} repair attempt(s).` };
}

async function markBlocked(root: string, task: Task, context: CompactContextResult, testCommand: string, red: TestRunResult | null, attempts: ImplementationEvidence["attempts"], failure: ParsedFailures): Promise<ImplementTaskResult> {
  const repository = new ArtifactRepository(root);
  const tasksFile = await repository.readTasks();
  if (tasksFile === null) throw new Error("Cannot update task status: tasks.json disappeared.");
  await repository.writeTasks({ ...tasksFile, blocked: [...new Set([...tasksFile.blocked, task.id])], tasks: tasksFile.tasks.map((candidate) => candidate.id === task.id ? { ...candidate, status: "blocked" } : candidate) });
  const state = await repository.readState();
  if (state !== null) await repository.writeState({ ...state, phase: "BLOCKED", currentTaskId: task.id, updatedAt: new Date().toISOString(), metrics: { ...state.metrics, repairLoops: state.metrics.repairLoops + attempts.length } });
  const evidence = await writeEvidence(root, { taskId: task.id, testCommand, red, green: null, related: null, attempts, failure, changedFiles: [...new Set(attempts.flatMap((attempt) => attempt.patch.changedFiles ?? []))], evidencePath: "" });
  return { ok: false, blocked: true, task: { ...task, status: "blocked" }, context, evidence, message: `${task.id} blocked after ${attempts.length} repair attempt(s): ${failure.summary}` };
}

async function writeEvidence(root: string, evidence: ImplementationEvidence): Promise<ImplementationEvidence> {
  const directory = join(root, ".hyperflow", "verification");
  await mkdir(directory, { recursive: true });
  const path = join(directory, `${evidence.taskId}-implementation.json`);
  const withPath = { ...evidence, evidencePath: path };
  await atomicWriteJson(path, withPath);
  if (evidence.failure !== null) await writeFile(join(directory, `${evidence.taskId}-failure-summary.md`), `# ${evidence.taskId} failure summary\n\n${evidence.failure.summary}\n`, "utf8");
  return withPath;
}

async function runRelatedTests(root: string, relatedCommand: string, targetedCommand: string): Promise<TestRunResult | null> {
  if (relatedCommand.trim() === "" || relatedCommand === targetedCommand) return null;
  return hf_run_tests({ targetDir: root, command: relatedCommand });
}

function resolveTask(tasks: readonly Task[], taskId: string | undefined): Task {
  const task = taskId === undefined || taskId === "next" ? tasks.find((candidate) => candidate.status === "pending" || candidate.status === "in_progress") : tasks.find((candidate) => candidate.id === taskId);
  if (task === undefined) throw new Error(taskId === undefined || taskId === "next" ? "No pending task is available." : `Task not found: ${taskId}`);
  return task;
}

function validateImplementationPreconditions(task: Task): void {
  if (task.type !== "scaffolding" && task.expectedTests.length === 0) throw new Error(`${task.id} cannot be implemented without expected test expectations.`);
  if (task.type !== "scaffolding" && task.specIds.length === 0 && task.decisionIds.length === 0) throw new Error(`${task.id} cannot mutate app code without linked specs or decisions.`);
}
