import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { relativePosix } from "../core/paths.js";

import { ArtifactRepository } from "../core/artifacts/index.js";

export interface CompactContextOptions {
  targetDir: string;
  taskId?: string;
  phase?: string;
}

export interface CompactContextResult {
  ok: boolean;
  target: string;
  phase: string | null;
  includes: string[];
  excludes: string[];
  artifacts: Array<{ path: string; content: string }>;
}

export async function hf_compact_context(options: CompactContextOptions): Promise<CompactContextResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  const tasks = await repository.readTasks();
  const currentTaskId = options.taskId ?? state?.currentTaskId ?? (await nextPendingTaskId(repository));
  const currentTask = currentTaskId === null ? null : tasks?.tasks.find((task) => task.id === currentTaskId) ?? null;
  const includePaths = new Set<string>([".hyperflow/state.json", ".hyperflow/test-map.json", ".hyperflow/quality-gates.json"]);
  if (tasks !== null) includePaths.add(".hyperflow/tasks.json");
  if (state?.activePlanId !== null && state?.activePlanId !== undefined) includePaths.add(`.hyperflow/plans/${state.activePlanId}.md`);
  for (const specId of currentTask?.specIds ?? []) includePaths.add(`.hyperflow/specs/${specId}.md`);
  for (const decisionId of currentTask?.decisionIds ?? []) includePaths.add(`.hyperflow/decisions/${decisionId}.md`);

  const artifacts: Array<{ path: string; content: string }> = [];
  for (const path of [...includePaths].sort()) {
    const content = await readFile(join(root, path), "utf8").catch((error: unknown) => isFileNotFoundError(error) ? null : Promise.reject(error));
    if (content !== null) artifacts.push({ path, content: compactContent(path, content, currentTaskId) });
  }

  const excludes = await excludedPaths(root, includePaths, tasks?.completed ?? []);
  return { ok: true, target: root, phase: options.phase ?? state?.phase ?? null, includes: artifacts.map((artifact) => artifact.path), excludes, artifacts };
}

async function nextPendingTaskId(repository: ArtifactRepository): Promise<string | null> {
  const tasks = await repository.readTasks();
  return tasks?.tasks.find((task) => task.status === "pending")?.id ?? null;
}

async function excludedPaths(root: string, includes: Set<string>, completedTaskIds: readonly string[]): Promise<string[]> {
  const hyperflow = join(root, ".hyperflow");
  const paths = await listFiles(hyperflow);
  const excluded = paths.map((path) => relativePosix(root, path)).filter((path) => !includes.has(path) && (isLog(path) || path.includes("/specs/") || path.includes("/prd/") || completedTaskIds.some((id) => path.includes(id))));
  return excluded.sort();
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => isFileNotFoundError(error) ? [] : Promise.reject(error));
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return listFiles(path);
    return [path];
  }));
  return nested.flat();
}

function compactContent(path: string, content: string, currentTaskId: string | null): string {
  if (path.endsWith("tasks.json") && currentTaskId !== null) {
    const parsed = JSON.parse(content) as { completed?: string[]; tasks?: Array<{ id?: string; status?: string; dependencies?: string[] }> };
    const retainedTasks = parsed.tasks?.filter((task) => task.id === currentTaskId || task.dependencies?.includes(currentTaskId) || task.status !== "completed") ?? [];
    const retainedIds = new Set(retainedTasks.map((task) => task.id).filter((id) => id !== undefined));
    return JSON.stringify({ ...parsed, tasks: retainedTasks, completed: parsed.completed?.filter((id) => retainedIds.has(id)) ?? [] }, null, 2);
  }
  return content.length > 12_000 ? `${content.slice(0, 12_000)}\n... [compacted]\n` : content;
}

function isLog(path: string): boolean {
  return path.endsWith(".log") || path.includes("logs/") || path.includes("/logs");
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
