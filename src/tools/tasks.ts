import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import { ArtifactRepository, atomicWriteFile } from "../core/artifacts/index.js";
import { detectStack } from "../adapters/stack-detection.js";
import { CURRENT_SCHEMA_VERSION, DecisionFrontmatterSchema, SpecFrontmatterSchema, TasksFileSchema, type PlanFrontmatter, type SpecFrontmatter, type Task, type TasksFile } from "../core/schemas/index.js";
import { loadWorkspace } from "../core/workspace.js";

export interface WriteTasksOptions {
  targetDir: string;
}

export interface WriteTasksResult {
  ok: boolean;
  path: string;
  dagPath: string;
  planId: string;
  tasks: Task[];
  validation: TaskValidationResult;
}

export interface NextTaskOptions {
  targetDir: string;
}

export interface NextTaskResult {
  ok: boolean;
  task: Task | null;
  ready: Task[];
  blocked: Task[];
  reason: string;
}

export interface TaskValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

interface ArtifactWithPath<TFrontmatter> {
  frontmatter: TFrontmatter;
  body: string;
  path: string;
}

export async function hf_write_tasks(options: WriteTasksOptions): Promise<WriteTasksResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  if (state === null) throw new Error("HyperFlow is not initialized: missing .hyperflow/state.json.");

  const plan = await readActiveOrLatestPlan(repository, root);
  if (plan === null) throw new Error("Cannot write tasks: no active or confirmed plan found.");

  const specs = await readMarkdownArtifacts(root, "specs", SpecFrontmatterSchema);
  if (specs.length === 0) throw new Error("Cannot write tasks: no atomic specs found in .hyperflow/specs.");
  const languages = await detectStack(root).then((stack) => stack.languages).catch(() => [] as string[]);
  const decisions = await readMarkdownArtifacts(root, "decisions", DecisionFrontmatterSchema);
  const workspace = await loadWorkspace(root);
  const planSpecIds = new Set(plan.frontmatter.related_specs);
  const relevantSpecs = specs.filter((spec) => planSpecIds.size === 0 || planSpecIds.has(spec.frontmatter.id));
  const relatedDecisionIds = new Set([...plan.frontmatter.related_decisions, ...decisions.flatMap((decision) => decision.frontmatter.related_specs.some((id) => planSpecIds.has(id)) ? [decision.frontmatter.id] : [])]);
  const relevantSpecIds = relevantSpecs.map((spec) => spec.frontmatter.id);
  const declaredDependencies = relevantDependencies(plan.frontmatter, relevantSpecIds);
  const taskIdBySpec = new Map(relevantSpecIds.map((specId, index) => [specId, taskIdForIndex(index)]));
  const tasks = relevantSpecs.map((spec, index) => taskFromSpec(spec, plan.frontmatter, [...relatedDecisionIds], index, languages, {
    dependencies: (declaredDependencies[spec.frontmatter.id] ?? []).map((specId) => taskIdBySpec.get(specId) as string),
    repo: repositoryNameForSpec(spec.frontmatter, workspace.repositories.map((repository) => repository.name), workspace.primary.name)
  }));
  deriveParallelizable(tasks);
  const tasksFile = TasksFileSchema.parse({ version: CURRENT_SCHEMA_VERSION, tasks, blocked: [], completed: [], dependenciesDeclared: true });
  const validation = validateTasks(tasksFile, specs.map((spec) => spec.frontmatter.id));
  if (!validation.ok) throw new Error(`Task validation failed: ${validation.errors.join("; ")}`);

  await repository.writeTasks(tasksFile);
  const dagPath = join(root, ".hyperflow", "task-dag.mmd");
  await atomicWriteFile(dagPath, renderDag(tasks));
  return { ok: true, path: join(root, ".hyperflow", "tasks.json"), dagPath, planId: plan.frontmatter.id, tasks, validation };
}

/**
 * Appends one task to the existing graph without losing its provenance.
 *
 * A bugfix or refactor task is the one write that adds to a generated graph
 * outside `/hf-tasks`. It must not reset `dependenciesDeclared` (which would
 * make the scheduler serialise the graph) and it must bind a repository, so
 * the appended task names the primary when it names none.
 */
export async function appendGeneratedTask(repository: ArtifactRepository, task: Task): Promise<TasksFile> {
  const existing = await repository.readTasks();
  if (existing !== null && existing.tasks.some((candidate) => candidate.id === task.id)) {
    throw new Error(`Task ${task.id} already exists in the graph.`);
  }
  const root = dirname(repository.hyperflowDir);
  const workspace = await loadWorkspace(root);
  const repoName = task.repo ?? workspace.primary.name;
  if (repoName !== workspace.primary.name && !workspace.repositories.some((entry) => entry.name === repoName)) {
    throw new Error(`Task ${task.id} names repository "${repoName}", which is not registered.`);
  }
  const next: TasksFile = {
    version: CURRENT_SCHEMA_VERSION,
    tasks: [...(existing?.tasks ?? []), { ...task, repo: repoName }],
    blocked: existing?.blocked ?? [],
    completed: existing?.completed ?? [],
    ...(existing?.dependenciesDeclared === undefined ? {} : { dependenciesDeclared: existing.dependenciesDeclared })
  };
  await repository.writeTasks(next);
  return next;
}

export async function hf_next_task(options: NextTaskOptions): Promise<NextTaskResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const tasksFile = await repository.readTasks();
  if (tasksFile === null) return { ok: false, task: null, ready: [], blocked: [], reason: "No tasks.json found. Run hf-tasks first." };

  const completed = new Set([...tasksFile.completed, ...tasksFile.tasks.filter((task) => ["passed", "skipped", "completed"].includes(task.status)).map((task) => task.id)]);
  const open = tasksFile.tasks.filter((task) => !completed.has(task.id) && task.status !== "blocked");
  const ready = open.filter((task) => task.dependencies.every((dependency) => completed.has(dependency))).sort(compareTasks);
  const blocked = open.filter((task) => !task.dependencies.every((dependency) => completed.has(dependency)) || tasksFile.blocked.includes(task.id));
  const task = ready[0] ?? null;
  return { ok: task !== null, task, ready, blocked, reason: task === null ? "No unblocked pending task is ready." : `Selected ${task.id}: ${task.title}` };
}

export function hf_validate_tasks(tasksFile: TasksFile, knownSpecIds: readonly string[] = []): TaskValidationResult {
  return validateTasks(tasksFile, knownSpecIds);
}

interface TaskFromSpecExtras {
  /** Task ids the generated task must wait for. */
  dependencies: string[];
  /** The registered repository the task runs in. */
  repo: string;
}

function taskFromSpec(spec: ArtifactWithPath<SpecFrontmatter>, plan: PlanFrontmatter, decisionIds: string[], index: number, languages: readonly string[] = [], extras: TaskFromSpecExtras): Task {
  const id = taskIdForIndex(index);
  const risk = riskForSpec(spec.frontmatter);
  const specIds = [spec.frontmatter.id];
  const relevantDecisionIds = unique([...spec.frontmatter.related_decisions, ...decisionIds]).filter((id) => /^DEC-\d{4}$/.test(id));
  const expectedTests = expectedTestsForSpec(spec.frontmatter);
  const acceptanceCriteria = spec.frontmatter.acceptance_criteria.length > 0 ? spec.frontmatter.acceptance_criteria : [`${spec.frontmatter.title} is implemented and reviewable.`];
  const filesLikelyTouched = inferFiles(spec.frontmatter, languages);
  return {
    id,
    title: spec.frontmatter.title,
    description: firstParagraph(spec.body) ?? `Implement ${spec.frontmatter.title}.`,
    type: spec.frontmatter.type === "non_goal" ? "documentation" : "implementation",
    priority: spec.frontmatter.type === "constraint" || risk === "high" ? "high" : "medium",
    status: "pending",
    planId: plan.id,
    repo: extras.repo,
    specIds,
    decisionIds: relevantDecisionIds,
    dependencies: extras.dependencies,
    expectedTests,
    risk,
    // Derived once every task's file set is known; see deriveParallelizable.
    parallelizable: false,
    acceptanceCriteria,
    filesLikelyTouched,
    related_specs: specIds,
    related_decisions: relevantDecisionIds,
    depends_on: extras.dependencies,
    blocked_by: spec.frontmatter.related_questions,
    files: filesLikelyTouched,
    testRefs: expectedTests
  };
}

function taskIdForIndex(index: number): string {
  return `TASK-${String(index + 1).padStart(4, "0")}`;
}

/**
 * Reads the plan's dependency declaration for the specs this run covers.
 *
 * A missing declaration is refused for a multi-task plan: writing a flat graph
 * would claim every task is independent without anyone having said so. A
 * one-task plan needs no declaration.
 */
function relevantDependencies(plan: PlanFrontmatter, relevantSpecIds: readonly string[]): Record<string, string[]> {
  const declared = plan.task_dependencies;
  if (declared === undefined) {
    if (relevantSpecIds.length > 1) {
      throw new Error(
        `Cannot write tasks: plan ${plan.id} declares no task_dependencies, so it would produce a flat graph. ` +
        `Add an entry for every spec, using an empty list for an independent one: ${relevantSpecIds.join(", ")}.`
      );
    }
    return relevantSpecIds.length === 0 ? {} : { [relevantSpecIds[0] as string]: [] };
  }

  const known = new Set(relevantSpecIds);
  const missing = relevantSpecIds.filter((id) => !(id in declared));
  if (missing.length > 0) {
    throw new Error(`Cannot write tasks: the plan's task_dependencies has no entry for ${missing.join(", ")}.`);
  }
  for (const [specId, dependencies] of Object.entries(declared)) {
    if (!known.has(specId)) continue;
    for (const dependency of dependencies) {
      if (dependency === specId) throw new Error(`Cannot write tasks: task_dependencies for ${specId} names itself.`);
      if (!known.has(dependency)) {
        throw new Error(`Cannot write tasks: task_dependencies for ${specId} names ${dependency}, which this plan does not cover.`);
      }
    }
  }
  return declared;
}

/** Resolves the repository a generated task runs in, refusing an unregistered name. */
function repositoryNameForSpec(spec: SpecFrontmatter, registeredNames: readonly string[], primaryName: string): string {
  const declared = spec.repo;
  if (declared === undefined) return primaryName;
  if (!registeredNames.includes(declared)) {
    throw new Error(`Cannot write tasks: spec ${spec.id} declares repository "${declared}", which is not registered. Registered repositories: ${registeredNames.join(", ")}.`);
  }
  return declared;
}

/**
 * A task is parallelizable when it waits for nothing and no other task expects
 * to touch one of its files. The scheduler re-derives the real decision at run
 * time; this snapshot is for reporting.
 */
function deriveParallelizable(tasks: readonly Task[]): void {
  for (const task of tasks) {
    const overlaps = tasks.some((other) => other.id !== task.id && other.filesLikelyTouched.some((file) => task.filesLikelyTouched.includes(file)));
    task.parallelizable = task.dependencies.length === 0 && !overlaps;
  }
}

function validateTasks(tasksFile: TasksFile, knownSpecIds: readonly string[]): TaskValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set(tasksFile.tasks.map((task) => task.id));
  const specIds = new Set(knownSpecIds);
  if (tasksFile.tasks.length === 0) errors.push("tasks.json must contain at least one task");
  for (const task of tasksFile.tasks) {
    if (task.type !== "scaffolding" && task.specIds.length === 0 && task.decisionIds.length === 0) errors.push(`${task.id}: implementation tasks must link to at least one spec or decision`);
    if (task.type === "implementation" && task.expectedTests.length === 0) errors.push(`${task.id}: implementation tasks must include expected tests`);
    if (task.acceptanceCriteria.length === 0) errors.push(`${task.id}: task must include acceptance criteria`);
    for (const dependency of task.dependencies) if (!ids.has(dependency)) errors.push(`${task.id}: dependency ${dependency} is not present`);
    for (const specId of task.specIds) if (specIds.size > 0 && !specIds.has(specId)) warnings.push(`${task.id}: spec ${specId} is not present`);
  }
  if (!tasksFile.tasks.some((task) => task.dependencies.length === 0 || task.dependencies.every((dependency) => tasksFile.completed.includes(dependency)))) errors.push("task DAG must have at least one starting task");
  if (hasCycle(tasksFile.tasks)) errors.push("task DAG contains a dependency cycle");
  return { ok: errors.length === 0, errors, warnings };
}

async function readActiveOrLatestPlan(repository: ArtifactRepository, root: string): Promise<ArtifactWithPath<PlanFrontmatter> | null> {
  const active = await repository.readActivePlan();
  if (active !== null) return { ...active, path: join(root, ".hyperflow", "plans", `${active.frontmatter.id}.md`) };
  const plans = await readPlanArtifacts(root);
  return plans.filter((plan) => ["active", "confirmed", "draft"].includes(plan.frontmatter.status)).sort((a, b) => a.frontmatter.id.localeCompare(b.frontmatter.id)).at(-1) ?? null;
}

async function readPlanArtifacts(root: string): Promise<Array<ArtifactWithPath<PlanFrontmatter>>> {
  const repository = new ArtifactRepository(root);
  const directory = join(root, ".hyperflow", "plans");
  const entries = await readdir(directory).catch((error: unknown) => isFileNotFoundError(error) ? [] : Promise.reject(error));
  const plans: Array<ArtifactWithPath<PlanFrontmatter>> = [];
  for (const entry of entries.filter((name) => name.endsWith(".md") && !name.endsWith("-comparison.md")).sort()) {
    const id = entry.slice(0, -3);
    const plan = await repository.readPlan(id);
    if (plan !== null) plans.push({ ...plan, path: join(directory, entry) });
  }
  return plans;
}

async function readMarkdownArtifacts<TFrontmatter>(root: string, directoryName: string, schema: { parse(value: unknown): TFrontmatter }): Promise<Array<ArtifactWithPath<TFrontmatter>>> {
  const directory = join(root, ".hyperflow", directoryName);
  const entries = await readdir(directory).catch((error: unknown) => isFileNotFoundError(error) ? [] : Promise.reject(error));
  const artifacts: Array<ArtifactWithPath<TFrontmatter>> = [];
  for (const entry of entries.filter((name) => name.endsWith(".md")).sort()) {
    const path = join(directory, entry);
    const parsed = parseMarkdown(await readFile(path, "utf8"));
    artifacts.push({ frontmatter: schema.parse(parsed.frontmatter), body: parsed.body, path });
  }
  return artifacts;
}

function parseMarkdown(markdown: string): { frontmatter: Record<string, unknown>; body: string } {
  if (!markdown.startsWith("---\n")) return { frontmatter: {}, body: markdown };
  const end = markdown.indexOf("\n---\n", 4);
  if (end === -1) return { frontmatter: {}, body: markdown };
  const frontmatter: Record<string, unknown> = {};
  for (const line of markdown.slice(4, end).split("\n")) {
    if (line.trim() === "") continue;
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    frontmatter[line.slice(0, separator).trim()] = JSON.parse(line.slice(separator + 1).trim()) as unknown;
  }
  return { frontmatter, body: markdown.slice(end + 5) };
}

function expectedTestsForSpec(spec: SpecFrontmatter): string[] {
  const tests = [`unit: ${spec.title}`];
  if (spec.acceptance_criteria.length > 0) tests.push(`acceptance: ${spec.acceptance_criteria[0]}`);
  if (spec.edge_cases.length > 0 || spec.type === "constraint") tests.push(`edge: ${spec.edge_cases[0] ?? spec.title}`);
  return tests;
}

function riskForSpec(spec: SpecFrontmatter): "low" | "medium" | "high" {
  if (spec.type === "constraint" || spec.edge_cases.length > 2) return "high";
  if (spec.edge_cases.length > 0 || spec.type === "quality" || spec.type === "refactor") return "medium";
  return "low";
}

/**
 * The files a task is expected to touch, derived from the spec and the
 * project's stack.
 *
 * The paths have to match the language the project actually uses: a Python
 * project is not served by a task that names a `.ts` file, and the generated
 * test command is built from these paths.
 */
export function inferFiles(spec: SpecFrontmatter, languages: readonly string[] = []): string[] {
  const slug = spec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || spec.id.toLowerCase();
  if (languages.includes("Python")) {
    return spec.type === "quality" ? [`tests/test_${slug}.py`] : [`src/${slug}.py`, `tests/test_${slug}.py`];
  }
  if (languages.includes("Go")) {
    return spec.type === "quality" ? [`${slug}_test.go`] : [`${slug}.go`, `${slug}_test.go`];
  }
  if (languages.includes("Rust")) {
    return spec.type === "quality" ? [`tests/${slug}.rs`] : [`src/${slug}.rs`, `tests/${slug}.rs`];
  }
  return spec.type === "quality" ? [`tests/${slug}.test.ts`] : [`src/${slug}.ts`, `tests/${slug}.test.ts`];
}

function compareTasks(a: Task, b: Task): number {
  return priorityScore(b.priority) - priorityScore(a.priority) || a.dependencies.length - b.dependencies.length || riskScore(a.risk) - riskScore(b.risk) || b.expectedTests.length - a.expectedTests.length || a.id.localeCompare(b.id);
}

function priorityScore(priority: Task["priority"]): number {
  return priority === "high" ? 3 : priority === "medium" ? 2 : 1;
}

function riskScore(risk: Task["risk"]): number {
  return risk === "low" ? 1 : risk === "medium" ? 2 : 3;
}

function hasCycle(tasks: readonly Task[]): boolean {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): boolean => {
    if (visited.has(id)) return false;
    if (visiting.has(id)) return true;
    visiting.add(id);
    for (const dependency of byId.get(id)?.dependencies ?? []) if (visit(dependency)) return true;
    visiting.delete(id);
    visited.add(id);
    return false;
  };
  return tasks.some((task) => visit(task.id));
}

function renderDag(tasks: readonly Task[]): string {
  const lines = ["flowchart TD"];
  for (const task of tasks) {
    lines.push(`  ${task.id.replace("-", "_")}["${task.id}: ${task.title.replace(/"/g, "'")}"]`);
    for (const dependency of task.dependencies) lines.push(`  ${dependency.replace("-", "_")} --> ${task.id.replace("-", "_")}`);
  }
  return `${lines.join("\n")}\n`;
}

function firstParagraph(markdown: string): string | null {
  return markdown.split(/\n\s*\n/).map((part) => part.replace(/^#+\s+/gm, "").trim()).find((part) => part.length > 0) ?? null;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.trim() !== ""))];
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
