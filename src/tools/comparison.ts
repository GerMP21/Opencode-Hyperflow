import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

import { ArtifactRepository, atomicWriteFile, type MarkdownArtifact } from "../core/artifacts/index.js";
import {
  DecisionFrontmatterSchema,
  QuestionFrontmatterSchema,
  SpecFrontmatterSchema,
  type DecisionFrontmatter,
  type PlanFrontmatter,
  type QuestionFrontmatter,
  type SpecFrontmatter,
  type Task
} from "../core/schemas/index.js";

export type PlanRisk = "low" | "medium" | "high";

export interface PlanTaskNode {
  id: string;
  title: string;
  specIds: string[];
  risk: PlanRisk;
  dependencies: string[];
  status: string;
}

export interface RiskChange {
  id: string;
  title: string;
  before: PlanRisk | null;
  after: PlanRisk | null;
  change: "added" | "removed" | "changed" | "unchanged";
}

export interface RiskDelta {
  tasks: RiskChange[];
  before: Record<PlanRisk, number>;
  after: Record<PlanRisk, number>;
  net: Record<PlanRisk, number>;
}

export interface ChangedAssumptions {
  blockingQuestionsAdded: string[];
  blockingQuestionsRemoved: string[];
  decisionsAdded: string[];
  decisionsRemoved: string[];
  questionStatus: Array<{ id: string; status: string }>;
}

export interface SpecCoverageDelta {
  previous: string[];
  current: string[];
  added: string[];
  removed: string[];
  retained: string[];
  knownSpecCount: number;
  previousCoveredCount: number;
  currentCoveredCount: number;
  coverageDelta: number;
}

export interface RescopedTask {
  id: string;
  before: PlanTaskNode;
  after: PlanTaskNode;
}

export interface TaskGraphImpact {
  added: PlanTaskNode[];
  removed: PlanTaskNode[];
  rescoped: RescopedTask[];
  unchanged: string[];
  addedDependencies: string[];
  removedDependencies: string[];
}

export interface MigrationStep {
  taskId: string;
  specIds: string[];
  classification: "valid" | "redo" | "abandon";
  reason: string;
}

export interface MigrationPlan {
  required: boolean;
  steps: MigrationStep[];
  reason: string;
}

export interface PlanComparison {
  previousPlanId: string;
  planId: string;
  previousVersion: number;
  planVersion: number;
  changedAssumptions: ChangedAssumptions;
  riskDelta: RiskDelta;
  specCoverageDelta: SpecCoverageDelta;
  taskGraphImpact: TaskGraphImpact;
  migration: MigrationPlan;
  markdown: string;
}

export interface BuildPlanComparisonOptions {
  targetDir: string;
  previousPlanId: string;
  planId: string;
}

export interface WritePlanComparisonResult {
  path: string;
  comparison: PlanComparison;
}

/**
 * Compares the plan being replaced with its successor.
 *
 * Every dimension is derived from recorded structures: plan frontmatter, the
 * task entries in `.hyperflow/tasks.json`, and the spec/question/decision
 * artifacts. Narrative plan prose is never inspected for deltas. When a plan
 * has no task entries yet its task graph is reconstructed from the plan's
 * recorded spec coverage mapping in the plan body (written by `hf_write_plan`)
 * and the spec artifacts, so a re-plan that happens before task generation can
 * still be compared.
 */
export async function buildPlanComparison(options: BuildPlanComparisonOptions): Promise<PlanComparison> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const previous = await repository.readPlan(options.previousPlanId);
  if (previous === null) throw new Error(`Previous plan not found: ${options.previousPlanId}`);
  const current = await repository.readPlan(options.planId);
  if (current === null) throw new Error(`Plan not found: ${options.planId}`);

  const specs = await readArtifacts(root, "specs", SpecFrontmatterSchema);
  const questions = await readArtifacts(root, "questions", QuestionFrontmatterSchema);
  const decisions = await readArtifacts(root, "decisions", DecisionFrontmatterSchema);

  const previousGraph = await recordedTaskGraph(root, previous, specs, null);
  const currentGraph = await recordedTaskGraph(root, current, specs, previousGraph);

  const changedAssumptions = computeChangedAssumptions(previous.frontmatter, current.frontmatter, questions);
  const specCoverageDelta = computeSpecCoverageDelta(previous.frontmatter, current.frontmatter, specs);
  const taskGraphImpact = computeTaskGraphImpact(previousGraph, currentGraph);
  const riskDelta = computeRiskDelta(previousGraph, currentGraph);
  const migration = computeMigration(previousGraph, currentGraph, specCoverageDelta);

  const comparison: Omit<PlanComparison, "markdown"> = {
    previousPlanId: previous.frontmatter.id,
    planId: current.frontmatter.id,
    previousVersion: previous.frontmatter.version,
    planVersion: current.frontmatter.version,
    changedAssumptions,
    riskDelta,
    specCoverageDelta,
    taskGraphImpact,
    migration
  };

  return { ...comparison, markdown: renderComparison(comparison, decisions) };
}

/** Writes `.hyperflow/plans/<planId>-comparison.md` and returns the rendered data. */
export async function writePlanComparison(options: BuildPlanComparisonOptions): Promise<WritePlanComparisonResult> {
  const root = resolve(options.targetDir);
  const comparison = await buildPlanComparison(options);
  const path = join(root, ".hyperflow", "plans", `${comparison.planId}-comparison.md`);
  await atomicWriteFile(path, comparison.markdown);
  return { path, comparison };
}

export function isComparisonFilename(filename: string): boolean {
  return filename.endsWith("-comparison.md");
}

async function recordedTaskGraph(
  root: string,
  plan: MarkdownArtifact<PlanFrontmatter>,
  specs: Array<MarkdownArtifact<SpecFrontmatter> & { path: string }>,
  previousGraph: PlanTaskNode[] | null
): Promise<PlanTaskNode[]> {
  const repository = new ArtifactRepository(root);
  const tasksFile = await repository.readTasks();
  const recorded = (tasksFile?.tasks ?? []).filter((task) => task.planId === plan.frontmatter.id);
  if (recorded.length > 0) return recorded.map(taskToNode).sort(compareTaskNodes);

  return derivePlannedTaskGraph(plan, specs, previousGraph);
}

function taskToNode(task: Task): PlanTaskNode {
  return {
    id: task.id,
    title: task.title,
    specIds: [...task.specIds].sort(),
    risk: task.risk,
    dependencies: [...task.dependencies].sort(),
    status: task.status
  };
}

/**
 * Reconstructs the task graph a plan implies before `hf_write_tasks` runs.
 * Task ids come from the plan's recorded `## Spec Coverage` mapping (a stable
 * `SPEC -> TASK` structure written by `hf_write_plan`), falling back to the
 * predecessor's id for the same spec so task identity survives a re-plan.
 */
function derivePlannedTaskGraph(
  plan: MarkdownArtifact<PlanFrontmatter>,
  specs: Array<MarkdownArtifact<SpecFrontmatter> & { path: string }>,
  previousGraph: PlanTaskNode[] | null
): PlanTaskNode[] {
  const specById = new Map(specs.map((spec) => [spec.frontmatter.id, spec.frontmatter]));
  const coverage = parseSpecCoverage(plan.body);
  const previousIdBySpec = new Map<string, string>();
  const previousTaskById = new Map<string, PlanTaskNode>();
  for (const task of previousGraph ?? []) {
    previousTaskById.set(task.id, task);
    for (const specId of task.specIds) if (!previousIdBySpec.has(specId)) previousIdBySpec.set(specId, task.id);
  }

  const usedIds = new Set([...coverage.values(), ...(previousGraph ?? []).map((task) => task.id)]);
  const nodes: PlanTaskNode[] = [];
  for (const specId of [...plan.frontmatter.related_specs].sort()) {
    const spec = specById.get(specId);
    // Prefer the coverage id, but never let a task id already owned by a
    // different spec in the predecessor silently change meaning.
    const coverageId = coverage.get(specId) ?? previousIdBySpec.get(specId);
    const owner = coverageId === undefined ? undefined : previousTaskById.get(coverageId);
    const reusable =
      coverageId !== undefined &&
      !nodes.some((node) => node.id === coverageId) &&
      (owner === undefined || owner.specIds.includes(specId));
    const id = reusable ? coverageId : nextTaskId(usedIds);
    usedIds.add(id);
    nodes.push({
      id,
      title: spec?.title ?? specId,
      specIds: [specId],
      risk: spec === undefined ? "medium" : riskForSpec(spec),
      dependencies: [],
      status: "pending"
    });
  }
  return nodes.sort(compareTaskNodes);
}

function parseSpecCoverage(body: string): Map<string, string> {
  const coverage = new Map<string, string>();
  for (const line of body.split(/\r?\n/)) {
    const match = /^-\s+(SPEC-(?:\d{4}|BUG-\d{4}|REFACTOR-\d{4})):\s+(TASK-\d{4})\b/.exec(line.trim());
    if (match?.[1] !== undefined && match[2] !== undefined) coverage.set(match[1], match[2]);
  }
  return coverage;
}

function nextTaskId(usedIds: ReadonlySet<string>): string {
  let highest = 0;
  for (const id of usedIds) {
    const match = /^TASK-(\d{4})$/.exec(id);
    if (match?.[1] !== undefined) highest = Math.max(highest, Number.parseInt(match[1], 10));
  }
  return `TASK-${String(highest + 1).padStart(4, "0")}`;
}

function riskForSpec(spec: SpecFrontmatter): PlanRisk {
  if (spec.type === "constraint" || spec.edge_cases.length > 2) return "high";
  if (spec.edge_cases.length > 0 || spec.type === "quality" || spec.type === "refactor") return "medium";
  return "low";
}

function computeChangedAssumptions(
  previous: PlanFrontmatter,
  current: PlanFrontmatter,
  questions: Array<MarkdownArtifact<QuestionFrontmatter> & { path: string }>
): ChangedAssumptions {
  const questionById = new Map(questions.map((question) => [question.frontmatter.id, question.frontmatter]));
  const questionIds = [...new Set([...previous.blocked_by, ...current.blocked_by])].sort();
  return {
    blockingQuestionsAdded: difference(current.blocked_by, previous.blocked_by),
    blockingQuestionsRemoved: difference(previous.blocked_by, current.blocked_by),
    decisionsAdded: difference(current.related_decisions, previous.related_decisions),
    decisionsRemoved: difference(previous.related_decisions, current.related_decisions),
    questionStatus: questionIds.map((id) => ({ id, status: questionById.get(id)?.status ?? "missing" }))
  };
}

function computeSpecCoverageDelta(
  previous: PlanFrontmatter,
  current: PlanFrontmatter,
  specs: Array<MarkdownArtifact<SpecFrontmatter> & { path: string }>
): SpecCoverageDelta {
  const previousCovered = [...previous.related_specs].sort();
  const currentCovered = [...current.related_specs].sort();
  return {
    previous: previousCovered,
    current: currentCovered,
    added: difference(currentCovered, previousCovered),
    removed: difference(previousCovered, currentCovered),
    retained: intersection(previousCovered, currentCovered),
    knownSpecCount: specs.length,
    previousCoveredCount: previousCovered.length,
    currentCoveredCount: currentCovered.length,
    coverageDelta: currentCovered.length - previousCovered.length
  };
}

function computeTaskGraphImpact(previous: PlanTaskNode[], current: PlanTaskNode[]): TaskGraphImpact {
  const previousById = new Map(previous.map((task) => [task.id, task]));
  const currentById = new Map(current.map((task) => [task.id, task]));
  const allIds = [...new Set([...previousById.keys(), ...currentById.keys()])].sort();
  const added: PlanTaskNode[] = [];
  const removed: PlanTaskNode[] = [];
  const rescoped: RescopedTask[] = [];
  const unchanged: string[] = [];

  for (const id of allIds) {
    const before = previousById.get(id);
    const after = currentById.get(id);
    if (before === undefined && after !== undefined) {
      added.push(after);
      continue;
    }
    if (before !== undefined && after === undefined) {
      removed.push(before);
      continue;
    }
    if (before === undefined || after === undefined) continue;
    if (sameStringSet(before.specIds, after.specIds) && before.title === after.title) {
      unchanged.push(id);
    } else {
      rescoped.push({ id, before, after });
    }
  }

  const previousEdges = dependencyEdges(previous);
  const currentEdges = dependencyEdges(current);
  return {
    added,
    removed,
    rescoped,
    unchanged,
    addedDependencies: difference(currentEdges, previousEdges),
    removedDependencies: difference(previousEdges, currentEdges)
  };
}

function computeRiskDelta(previous: PlanTaskNode[], current: PlanTaskNode[]): RiskDelta {
  const previousById = new Map(previous.map((task) => [task.id, task]));
  const currentById = new Map(current.map((task) => [task.id, task]));
  const allIds = [...new Set([...previousById.keys(), ...currentById.keys()])].sort();
  const tasks: RiskChange[] = [];
  const before = emptyRiskCounts();
  const after = emptyRiskCounts();

  for (const task of previous) before[task.risk] += 1;
  for (const task of current) after[task.risk] += 1;

  for (const id of allIds) {
    const previousTask = previousById.get(id);
    const currentTask = currentById.get(id);
    const beforeRisk = previousTask?.risk ?? null;
    const afterRisk = currentTask?.risk ?? null;
    const change: RiskChange["change"] =
      beforeRisk === null ? "added" : afterRisk === null ? "removed" : beforeRisk === afterRisk ? "unchanged" : "changed";
    tasks.push({
      id,
      title: currentTask?.title ?? previousTask?.title ?? id,
      before: beforeRisk,
      after: afterRisk,
      change
    });
  }

  return {
    tasks,
    before,
    after,
    net: {
      low: after.low - before.low,
      medium: after.medium - before.medium,
      high: after.high - before.high
    }
  };
}

function computeMigration(previous: PlanTaskNode[], current: PlanTaskNode[], coverage: SpecCoverageDelta): MigrationPlan {
  const completed = previous.filter((task) => ["completed", "passed", "skipped"].includes(task.status));
  if (completed.length === 0) {
    return {
      required: false,
      steps: [],
      reason: "No migration required: no task from the predecessor plan has been started."
    };
  }

  const currentSpecs = new Set(coverage.current);
  const currentById = new Map(current.map((task) => [task.id, task]));
  const steps: MigrationStep[] = [];
  for (const task of completed.sort(compareTaskNodes)) {
    const specIds = [...task.specIds].sort();
    const covered = specIds.filter((specId) => currentSpecs.has(specId));
    if (covered.length === 0) {
      steps.push({
        taskId: task.id,
        specIds,
        classification: "abandon",
        reason: `Completed work is abandoned: ${specIds.join(", ")} is not covered by the new plan.`
      });
      continue;
    }
    if (covered.length !== specIds.length) {
      steps.push({
        taskId: task.id,
        specIds,
        classification: "redo",
        reason: `Completed work must be redone: only ${covered.join(", ")} remains covered.`
      });
      continue;
    }
    const successor = currentById.get(task.id);
    if (successor !== undefined && !sameStringSet(successor.specIds, specIds)) {
      steps.push({
        taskId: task.id,
        specIds,
        classification: "redo",
        reason: `Completed work must be redone: ${task.id} is re-scoped to ${successor.specIds.join(", ")}.`
      });
      continue;
    }
    steps.push({
      taskId: task.id,
      specIds,
      classification: "valid",
      reason: `Completed work remains valid: ${specIds.join(", ")} is still covered.`
    });
  }

  return {
    required: steps.some((step) => step.classification !== "valid"),
    steps,
    reason: steps.some((step) => step.classification !== "valid")
      ? "Some completed work must be redone or abandoned before the new plan can continue."
      : "No migration required: every completed task remains valid under the new plan."
  };
}

function renderComparison(
  comparison: Omit<PlanComparison, "markdown">,
  decisions: Array<MarkdownArtifact<DecisionFrontmatter> & { path: string }>
): string {
  const decisionById = new Map(decisions.map((decision) => [decision.frontmatter.id, decision.frontmatter]));
  const lines: string[] = [
    `# Plan Comparison: ${comparison.previousPlanId} → ${comparison.planId}`,
    "",
    `Predecessor: ${comparison.previousPlanId} (version ${comparison.previousVersion})`,
    `Successor: ${comparison.planId} (version ${comparison.planVersion})`,
    `Supersedes: ${comparison.previousPlanId}`,
    "",
    "## Changed Assumptions",
    "",
    "### Blocking questions added",
    "",
    ...renderList(comparison.changedAssumptions.blockingQuestionsAdded),
    "",
    "### Blocking questions removed",
    "",
    ...renderList(comparison.changedAssumptions.blockingQuestionsRemoved),
    "",
    "### Decisions added",
    "",
    ...renderDecisionList(comparison.changedAssumptions.decisionsAdded, decisionById),
    "",
    "### Decisions removed",
    "",
    ...renderDecisionList(comparison.changedAssumptions.decisionsRemoved, decisionById),
    "",
    "### Question status",
    "",
    ...(comparison.changedAssumptions.questionStatus.length === 0
      ? ["None."]
      : comparison.changedAssumptions.questionStatus.map((question) => `- ${question.id}: ${question.status}`)),
    "",
    "## Risk Delta",
    "",
    "| Task | Before | After | Change |",
    "| --- | --- | --- | --- |",
    ...comparison.riskDelta.tasks.map(
      (task) => `| ${task.id} | ${task.before ?? "—"} | ${task.after ?? "—"} | ${task.change} |`
    ),
    "",
    `Before: ${renderRiskCounts(comparison.riskDelta.before)}.`,
    `After: ${renderRiskCounts(comparison.riskDelta.after)}.`,
    `Net: ${renderNetRisk(comparison.riskDelta.net)}.`,
    "",
    "## Spec Coverage Delta",
    "",
    `Known specs: ${comparison.specCoverageDelta.knownSpecCount}`,
    `Covered: ${comparison.specCoverageDelta.previousCoveredCount} → ${comparison.specCoverageDelta.currentCoveredCount} (change ${formatSigned(comparison.specCoverageDelta.coverageDelta)})`,
    "",
    "### Newly covered specs",
    "",
    ...renderList(comparison.specCoverageDelta.added),
    "",
    "### No longer covered specs",
    "",
    ...renderList(comparison.specCoverageDelta.removed),
    "",
    "### Retained specs",
    "",
    ...renderList(comparison.specCoverageDelta.retained),
    "",
    "## Task Graph Impact",
    "",
    "### Added tasks",
    "",
    ...renderTaskList(comparison.taskGraphImpact.added),
    "",
    "### Removed tasks",
    "",
    ...renderTaskList(comparison.taskGraphImpact.removed),
    "",
    "### Re-scoped tasks",
    "",
    ...(comparison.taskGraphImpact.rescoped.length === 0
      ? ["None."]
      : comparison.taskGraphImpact.rescoped.map(
          (task) => `- ${task.id}: [${task.before.specIds.join(", ")}] → [${task.after.specIds.join(", ")}]`
        )),
    "",
    "### Dependency edges added",
    "",
    ...renderList(comparison.taskGraphImpact.addedDependencies),
    "",
    "### Dependency edges removed",
    "",
    ...renderList(comparison.taskGraphImpact.removedDependencies),
    "",
    "### Unchanged tasks",
    "",
    ...renderList(comparison.taskGraphImpact.unchanged),
    "",
    "## Migration Steps",
    "",
    comparison.migration.reason,
    "",
    ...(comparison.migration.steps.length === 0
      ? ["- No migration steps."]
      : comparison.migration.steps.map(
          (step) => `- ${step.taskId} (${step.classification}): ${step.reason}`
        )),
    ""
  ];
  return lines.join("\n");
}

function renderList(values: readonly string[]): string[] {
  return values.length === 0 ? ["None."] : values.map((value) => `- ${value}`);
}

function renderDecisionList(
  ids: readonly string[],
  decisions: ReadonlyMap<string, DecisionFrontmatter>
): string[] {
  return ids.length === 0
    ? ["None."]
    : ids.map((id) => `- ${id}: ${decisions.get(id)?.title ?? "unknown decision"}`);
}

function renderTaskList(tasks: readonly PlanTaskNode[]): string[] {
  return tasks.length === 0
    ? ["None."]
    : tasks.map((task) => `- ${task.id}: ${task.title} (${task.specIds.join(", ")}; risk ${task.risk})`);
}

function renderRiskCounts(counts: Record<PlanRisk, number>): string {
  return `high ${counts.high}, medium ${counts.medium}, low ${counts.low}`;
}

function renderNetRisk(net: Record<PlanRisk, number>): string {
  return `high ${formatSigned(net.high)}, medium ${formatSigned(net.medium)}, low ${formatSigned(net.low)}`;
}

function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

function dependencyEdges(tasks: readonly PlanTaskNode[]): string[] {
  const edges: string[] = [];
  for (const task of tasks) {
    for (const dependency of task.dependencies) edges.push(`${dependency}->${task.id}`);
  }
  return [...new Set(edges)].sort();
}

function emptyRiskCounts(): Record<PlanRisk, number> {
  return { low: 0, medium: 0, high: 0 };
}

function difference(values: readonly string[], excluded: readonly string[]): string[] {
  const exclude = new Set(excluded);
  return [...new Set(values.filter((value) => !exclude.has(value)))].sort();
}

function intersection(values: readonly string[], other: readonly string[]): string[] {
  const include = new Set(other);
  return [...new Set(values.filter((value) => include.has(value)))].sort();
}

function sameStringSet(left: readonly string[], right: readonly string[]): boolean {
  const a = [...new Set(left)].sort();
  const b = [...new Set(right)].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function compareTaskNodes(left: PlanTaskNode, right: PlanTaskNode): number {
  return left.id.localeCompare(right.id);
}

async function readArtifacts<TFrontmatter>(
  root: string,
  directoryName: string,
  schema: { parse(value: unknown): TFrontmatter }
): Promise<Array<MarkdownArtifact<TFrontmatter> & { path: string }>> {
  const directory = join(root, ".hyperflow", directoryName);
  const entries = await readdir(directory).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  });
  const artifacts: Array<MarkdownArtifact<TFrontmatter> & { path: string }> = [];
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

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
