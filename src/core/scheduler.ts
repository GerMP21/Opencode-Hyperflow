import { join } from "node:path";

import { ArtifactRepository, atomicWriteJson } from "./artifacts/index.js";
import type { Task, TasksFile } from "./schemas/index.js";

export type SchedulerTaskStatus = "completed" | "failed";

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
}

export interface SchedulerTaskResult {
  taskId: string;
  groupId: string;
  status: SchedulerTaskStatus;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  executionOrder: number;
  filesLocked: string[];
  conflictsWith: string[];
  error: string | null;
}

export interface SchedulerRunResult {
  version: 1;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  groups: SchedulerGroup[];
  results: SchedulerTaskResult[];
  artifactPath: string;
}

export type SchedulerExecutor = (task: Task, context: SchedulerTaskContext) => Promise<void> | void;

export interface SchedulerOptions {
  repository?: ArtifactRepository;
  executor?: SchedulerExecutor;
  resultPath?: string;
}

interface TaskNode {
  task: Task;
  files: string[];
}

const defaultExecutor: SchedulerExecutor = () => undefined;

export async function runParallelScheduler(rootDir: string, options: SchedulerOptions = {}): Promise<SchedulerRunResult> {
  const repository = options.repository ?? new ArtifactRepository(rootDir);
  const tasksFile = await repository.readTasks();
  return scheduleTasks(tasksFile ?? { version: 1, tasks: [], blocked: [], completed: [] }, repository, options);
}

export async function scheduleTasks(tasksFile: TasksFile, repository: ArtifactRepository, options: SchedulerOptions = {}): Promise<SchedulerRunResult> {
  const started = new Date();
  const groups = groupTasksByFileConflicts(tasksFile.tasks);
  const executor = options.executor ?? defaultExecutor;
  const results: SchedulerTaskResult[] = [];
  let executionOrder = 0;

  await Promise.all(
    groups.map(async (group) => {
      for (const taskId of group.taskIds) {
        const task = tasksFile.tasks.find((candidate) => candidate.id === taskId);
        if (task === undefined) {
          throw new Error(`Scheduler group referenced missing task: ${taskId}`);
        }

        const order = ++executionOrder;
        const taskStarted = new Date();
        const conflictingTaskIds = group.taskIds.filter((candidateId) => candidateId !== task.id && shareAnyFile(task.filesLikelyTouched, taskById(tasksFile, candidateId).filesLikelyTouched));

        try {
          await executor(task, {
            groupId: group.id,
            filesLocked: normalizeFiles(task.filesLikelyTouched),
            executionOrder: order,
            conflictsWith: conflictingTaskIds
          });
          results.push(finishedTaskResult(task, group.id, "completed", taskStarted, order, conflictingTaskIds, null));
        } catch (error) {
          results.push(finishedTaskResult(task, group.id, "failed", taskStarted, order, conflictingTaskIds, errorMessage(error)));
        }
      }
    })
  );

  const ended = new Date();
  const artifactPath = options.resultPath ?? join(repository.hyperflowDir, "scheduler-results.json");
  const runResult: SchedulerRunResult = {
    version: 1,
    startedAt: started.toISOString(),
    endedAt: ended.toISOString(),
    durationMs: ended.getTime() - started.getTime(),
    groups,
    results: results.sort((left, right) => left.executionOrder - right.executionOrder),
    artifactPath
  };

  await atomicWriteJson(artifactPath, runResult);
  return runResult;
}

export function groupTasksByFileConflicts(tasks: Task[]): SchedulerGroup[] {
  const nodes = tasks.map((task) => ({ task, files: normalizeFiles(task.filesLikelyTouched) }));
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

function finishedTaskResult(
  task: Task,
  groupId: string,
  status: SchedulerTaskStatus,
  started: Date,
  executionOrder: number,
  conflictsWith: string[],
  error: string | null
): SchedulerTaskResult {
  const ended = new Date();
  return {
    taskId: task.id,
    groupId,
    status,
    startedAt: started.toISOString(),
    endedAt: ended.toISOString(),
    durationMs: ended.getTime() - started.getTime(),
    executionOrder,
    filesLocked: normalizeFiles(task.filesLikelyTouched),
    conflictsWith,
    error
  };
}

function taskById(tasksFile: TasksFile, taskId: string): Task {
  const task = tasksFile.tasks.find((candidate) => candidate.id === taskId);
  if (task === undefined) {
    throw new Error(`Unknown task id: ${taskId}`);
  }

  return task;
}

function shareAnyFile(left: string[], right: string[]): boolean {
  const rightFiles = new Set(normalizeFiles(right));
  return normalizeFiles(left).some((file) => rightFiles.has(file));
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
