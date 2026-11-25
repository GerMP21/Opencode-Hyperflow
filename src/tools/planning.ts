import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { detectStack } from "../adapters/stack-detection.js";
import { ArtifactRepository, type MarkdownArtifact } from "../core/artifacts/index.js";
import { DecisionFrontmatterSchema, PlanFrontmatterSchema, QuestionFrontmatterSchema, SpecFrontmatterSchema, type DecisionFrontmatter, type PlanFrontmatter, type QuestionFrontmatter, type SpecFrontmatter, type State } from "../core/schemas/index.js";
import { isComparisonFilename } from "./comparison.js";

export interface WritePlanOptions {
  targetDir: string;
  title?: string;
  feedback?: string | null;
  relatedDecisionIds?: string[];
  /** The plan version this one replaces, so a re-plan keeps a readable chain. */
  supersedes?: string | null;
  /**
   * Declared task dependencies, keyed by spec id. An empty list declares the
   * spec independent. Omit the whole map to leave the plan undeclared; a
   * multi-task plan is then refused by `/hf-tasks` rather than given a
   * fabricated order.
   */
  taskDependencies?: Record<string, string[]>;
  /**
   * Dependencies inherited from a superseded plan. Entries for specs no longer
   * related are dropped, and a spec introduced by this plan simply has no
   * entry. Used by `/hf-replan`; an explicit `taskDependencies` wins.
   */
  partialTaskDependencies?: Record<string, string[]>;
}

export interface WritePlanResult {
  id: string;
  path: string;
  validation: PlanValidationResult;
}

export interface PlanValidationResult {
  ok: boolean;
  planId: string;
  coverage: number;
  errors: string[];
  warnings: string[];
  unmappedSpecs: string[];
}

export interface ActivatePlanResult {
  ok: boolean;
  planId: string;
  previousPlanId: string | null;
  activePlanPath: string | null;
  validation: PlanValidationResult;
  /** Present when activation was refused, naming the missing precondition. */
  reason?: string;
}

interface ArtifactWithPath<TFrontmatter> extends MarkdownArtifact<TFrontmatter> {
  path: string;
}

export async function hf_write_plan(options: WritePlanOptions): Promise<WritePlanResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const state = await readRequiredState(repository);
  const specs = await readSpecs(root);
  if (specs.length === 0) {
    throw new Error("Cannot write plan: no atomic specs found in .hyperflow/specs.");
  }

  const unresolvedBlocking = await unresolvedBlockingQuestions(root);
  if (state.project.stackStatus === "unknown" && unresolvedBlocking.length > 0) {
    throw new Error(`Cannot write plan while blocking stack questions remain unresolved: ${unresolvedBlocking.map((question) => question.frontmatter.id).join(", ")}`);
  }

  const decisions = await readDecisions(root);
  const stack = await detectStack(root);
  const now = new Date().toISOString();
  const id = await repository.allocateId("plan");
  const version = Number.parseInt(id.slice(id.lastIndexOf("-") + 1), 10);
  const relatedDecisionIds = unique([...decisions.map((decision) => decision.frontmatter.id), ...(options.relatedDecisionIds ?? [])]);
  const specIds = specs.map((spec) => spec.frontmatter.id);
  const declaredDependencies = resolveTaskDependencies(specIds, options.taskDependencies, { requireComplete: true });
  const inheritedDependencies = resolveTaskDependencies(specIds, options.partialTaskDependencies, { requireComplete: false });
  const taskDependencies = declaredDependencies ?? inheritedDependencies;
  const frontmatter: PlanFrontmatter = PlanFrontmatterSchema.parse({
    id,
    title: options.title ?? `Technical plan ${version}`,
    status: "draft",
    version,
    related_specs: specIds,
    related_decisions: relatedDecisionIds,
    blocked_by: unresolvedBlocking.map((question) => question.frontmatter.id),
    supersedes: options.supersedes ?? null,
    ...(taskDependencies === undefined ? {} : { task_dependencies: taskDependencies }),
    createdAt: now,
    updatedAt: now
  });
  const body = renderPlanBody(frontmatter, specs, decisions, state, stack, options.feedback ?? null);
  await repository.writePlan({ frontmatter, body });
  const validation = await hf_validate_plan({ targetDir: root, planId: id });
  return { id, path: join(root, ".hyperflow", "plans", `${id}.md`), validation };
}

export async function hf_validate_plan(options: { targetDir: string; planId: string }): Promise<PlanValidationResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const plan = await repository.readPlan(options.planId);
  if (plan === null) {
    throw new Error(`Plan not found: ${options.planId}`);
  }

  const specs = await readSpecs(root);
  const decisions = await readDecisions(root);
  const questions = await readQuestions(root);
  const specIds = new Set(specs.map((spec) => spec.frontmatter.id));
  const decisionIds = new Set(decisions.map((decision) => decision.frontmatter.id));
  const questionIds = new Set(questions.map((question) => question.frontmatter.id));
  const errors: string[] = [];
  const warnings: string[] = [];

  const unmappedSpecs = [...specIds].filter((id) => !plan.frontmatter.related_specs.includes(id));
  for (const id of unmappedSpecs) {
    errors.push(`${options.planId}: missing task coverage for ${id}`);
  }

  for (const id of plan.frontmatter.related_specs) {
    if (!specIds.has(id)) errors.push(`${options.planId}: related spec ${id} is not present`);
  }
  for (const id of plan.frontmatter.related_decisions) {
    if (!decisionIds.has(id)) warnings.push(`${options.planId}: related decision ${id} is not present`);
  }
  for (const id of plan.frontmatter.blocked_by) {
    if (!questionIds.has(id)) errors.push(`${options.planId}: blocking question ${id} is not present`);
  }

  const declaredDependencies = plan.frontmatter.task_dependencies;
  if (declaredDependencies !== undefined) {
    for (const id of plan.frontmatter.related_specs) {
      // A missing entry is a warning, not a plan error: the plan is valid and
      // `/hf-tasks` is the point that refuses a multi-task graph without it.
      if (!(id in declaredDependencies)) warnings.push(`${options.planId}: task_dependencies has no entry for ${id}`);
    }
    for (const [id, dependencies] of Object.entries(declaredDependencies)) {
      if (!plan.frontmatter.related_specs.includes(id)) errors.push(`${options.planId}: task_dependencies names ${id}, which is not a related spec`);
      for (const dependency of dependencies) {
        if (dependency === id) errors.push(`${options.planId}: task_dependencies for ${id} names itself`);
        else if (!plan.frontmatter.related_specs.includes(dependency)) errors.push(`${options.planId}: task dependency ${id} names ${dependency}, which is not a related spec`);
      }
    }
    const cycle = findDependencyCycle(declaredDependencies);
    if (cycle !== null) errors.push(`${options.planId}: task_dependencies contains a cycle: ${cycle.join(" → ")}`);
  }

  const unresolved = questions.filter((question) => question.frontmatter.status === "unresolved" && question.frontmatter.blocks.length > 0);
  if (unresolved.length > 0) {
    errors.push(`Unresolved blocking questions remain: ${unresolved.map((question) => question.frontmatter.id).join(", ")}`);
  }

  if (!hasSection(plan.body, "Architecture")) errors.push(`${options.planId}: architecture alignment section is missing`);
  if (!hasNonEmptyBullets(plan.body, "Risk Register")) errors.push(`${options.planId}: risk assessment is missing`);
  if (!hasNonEmptyBullets(plan.body, "Dependencies")) errors.push(`${options.planId}: dependencies are missing`);
  if (!hasSection(plan.body, "Test Strategy")) errors.push(`${options.planId}: test strategy is missing`);
  if (!hasSection(plan.body, "Spec Coverage")) errors.push(`${options.planId}: spec coverage section is missing`);

  const coverage = specIds.size === 0 ? 0 : (specIds.size - unmappedSpecs.length) / specIds.size;
  return { ok: errors.length === 0, planId: options.planId, coverage, errors, warnings, unmappedSpecs };
}

export async function hf_activate_plan(options: { targetDir: string; planId: string }): Promise<ActivatePlanResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const state = await readRequiredState(repository);
  const plan = await repository.readPlan(options.planId);
  if (plan === null) {
    throw new Error(`Plan not found: ${options.planId}`);
  }
  const validation = await hf_validate_plan({ targetDir: root, planId: options.planId });
  if (!validation.ok) {
    throw new Error(`Cannot activate invalid plan ${options.planId}: ${validation.errors.join("; ")}`);
  }

  // Activation is not an approval. The approval is recorded by the
  // human-initiated command path; a model tool call must not be able to open
  // the kernel gate by activating a plan it wrote.
  if (state.approvals.planApproved !== true) {
    return {
      ok: false,
      planId: options.planId,
      previousPlanId: state.activePlanId,
      activePlanPath: null,
      validation,
      reason:
        "The plan approval is not recorded. Approve the plan through the human-initiated command path " +
        "(/hf-plan --approve or /hf-replan --approve) before activating it."
    };
  }

  const now = new Date().toISOString();
  await repository.writePlan({ frontmatter: { ...plan.frontmatter, status: "active", updatedAt: now }, body: plan.body });
  // The workflow phase is owned by the kernel. The command layer requests the
  // PLAN_CONFIRMED transition; an activation performed directly through this
  // tool updates the active-plan bookkeeping without touching `phase`.
  const nextState: State = {
    ...state,
    activePlanId: options.planId,
    updatedAt: now,
    metrics: { ...state.metrics, planVersions: Math.max(state.metrics.planVersions, plan.frontmatter.version) }
  };
  await repository.writeState(nextState);
  const activePlanPath = await repository.regenerateActivePlan();
  return { ok: true, planId: options.planId, previousPlanId: state.activePlanId, activePlanPath, validation };
}

export interface PlanHistoryEntry {
  id: string;
  version: number;
  supersedes: string | null;
  status: PlanFrontmatter["status"];
  createdAt: string;
}

/**
 * Returns the plan version chain, newest first, by following `supersedes`
 * links from the chain tip. The chain tip is the active plan when it is a tip,
 * otherwise the newest unreferenced plan. Ids are never used to order the
 * chain, only to break ties between several independent tips.
 */
export async function hf_plan_history(options: { targetDir: string }): Promise<PlanHistoryEntry[]> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const plans = await readPlanArtifacts(root);
  if (plans.length === 0) return [];

  const byId = new Map(plans.map((plan) => [plan.frontmatter.id, plan]));
  const referenced = new Set(plans.map((plan) => plan.frontmatter.supersedes).filter((id): id is string => id !== null));
  const tips = plans.filter((plan) => !referenced.has(plan.frontmatter.id));
  const state = await repository.readState();
  const activePlanId = state?.activePlanId ?? null;
  const activeTip = activePlanId === null ? undefined : tips.find((plan) => plan.frontmatter.id === activePlanId);
  const head =
    activeTip ??
    [...tips].sort(
      (left, right) =>
        right.frontmatter.version - left.frontmatter.version ||
        right.frontmatter.createdAt.localeCompare(left.frontmatter.createdAt) ||
        right.frontmatter.id.localeCompare(left.frontmatter.id)
    )[0];
  if (head === undefined) return [];

  const chain: PlanHistoryEntry[] = [];
  const seen = new Set<string>();
  let current: PlanFrontmatter | undefined = head.frontmatter;
  while (current !== undefined && !seen.has(current.id)) {
    seen.add(current.id);
    chain.push({
      id: current.id,
      version: current.version,
      supersedes: current.supersedes ?? null,
      status: current.status,
      createdAt: current.createdAt
    });
    current = current.supersedes === null || current.supersedes === undefined ? undefined : byId.get(current.supersedes)?.frontmatter;
  }
  return chain;
}

async function readPlanArtifacts(root: string): Promise<Array<ArtifactWithPath<PlanFrontmatter>>> {
  const directory = join(root, ".hyperflow", "plans");
  const entries = await readdir(directory).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  });
  const plans: Array<ArtifactWithPath<PlanFrontmatter>> = [];
  for (const entry of entries.filter((name) => name.endsWith(".md") && !isComparisonFilename(name)).sort()) {
    const id = entry.slice(0, -3);
    const plan = await new ArtifactRepository(root).readPlan(id);
    if (plan !== null) plans.push({ ...plan, path: join(directory, entry) });
  }
  return plans;
}

async function readRequiredState(repository: ArtifactRepository): Promise<State> {
  const state = await repository.readState();
  if (state === null) throw new Error("HyperFlow is not initialized: missing .hyperflow/state.json.");
  return state;
}

async function readSpecs(root: string): Promise<Array<ArtifactWithPath<SpecFrontmatter>>> {
  return readMarkdownArtifacts(root, "specs", SpecFrontmatterSchema);
}

async function readQuestions(root: string): Promise<Array<ArtifactWithPath<QuestionFrontmatter>>> {
  return readMarkdownArtifacts(root, "questions", QuestionFrontmatterSchema);
}

async function readDecisions(root: string): Promise<Array<ArtifactWithPath<DecisionFrontmatter>>> {
  return readMarkdownArtifacts(root, "decisions", DecisionFrontmatterSchema);
}

async function unresolvedBlockingQuestions(root: string): Promise<Array<ArtifactWithPath<QuestionFrontmatter>>> {
  return (await readQuestions(root)).filter((question) => question.frontmatter.status === "unresolved" && question.frontmatter.blocks.length > 0);
}

async function readMarkdownArtifacts<TFrontmatter>(root: string, directoryName: string, schema: { parse(value: unknown): TFrontmatter }): Promise<Array<ArtifactWithPath<TFrontmatter>>> {
  const directory = join(root, ".hyperflow", directoryName);
  const entries = await readdir(directory).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  });
  const artifacts: Array<ArtifactWithPath<TFrontmatter>> = [];
  for (const entry of entries.filter((name) => name.endsWith(".md")).sort()) {
    const path = join(directory, entry);
    const parsed = parseMarkdown(await readFile(path, "utf8"));
    artifacts.push({ frontmatter: schema.parse(parsed.frontmatter), body: parsed.body, path });
  }
  return artifacts;
}

function renderPlanBody(frontmatter: PlanFrontmatter, specs: Array<ArtifactWithPath<SpecFrontmatter>>, decisions: Array<ArtifactWithPath<DecisionFrontmatter>>, state: State, stack: Awaited<ReturnType<typeof detectStack>>, feedback: string | null): string {
  const languages = unique([...state.project.languages, ...stack.languages]).join(", ") || "unspecified language";
  const frameworks = unique([...state.project.frameworks, ...stack.frameworks]).join(", ") || "minimal framework footprint";
  const packageManager = state.project.packageManager ?? stack.packageManager ?? "project default package manager";
  const decisionLines = decisions.length === 0 ? ["- No accepted decisions recorded yet; follow atomic specs and keep architecture minimal."] : decisions.map((decision) => `- ${decision.frontmatter.id}: ${decision.frontmatter.decision ?? decision.frontmatter.title}`);
  const coverageLines = specs.map((spec, index) => `- ${spec.frontmatter.id}: TASK-${String(index + 1).padStart(4, "0")} covers ${spec.frontmatter.title}.`);
  return [
    `# ${frontmatter.title}`,
    "",
    `Plan ID: ${frontmatter.id}`,
    `Version: ${frontmatter.version}`,
    "",
    "## Source Inputs",
    "",
    ...specs.map((spec) => `- ${spec.frontmatter.id}: ${spec.frontmatter.title} (${spec.frontmatter.source ?? "no source"})`),
    "",
    "## Decisions",
    "",
    ...decisionLines,
    ...(feedback === null ? [] : ["", "## Re-planning Feedback", "", feedback]),
    "",
    "## Architecture",
    "",
    `Use ${languages} with ${frameworks}. Keep module boundaries aligned to the atomic specs and avoid adding infrastructure that is not required by the captured PRD. Package operations should use ${packageManager}.`,
    "",
    "## Data Model",
    "",
    "Model only the entities implied by the covered specs. Persist workflow state and artifact relationships through HyperFlow files unless a spec explicitly requires an application database.",
    "",
    "## API Contracts",
    "",
    "- Provide command-level contracts for user-triggered workflow actions.",
    "- Keep file artifact contracts stable: YAML frontmatter plus markdown body.",
    "",
    "## Dependencies",
    "",
    `- Runtime stack: ${languages}.`,
    `- Package manager: ${packageManager}.`,
    "- HyperFlow atomic artifact repository and workflow kernel.",
    "",
    "## Task Dependencies",
    "",
    ...dependencyLines(frontmatter),
    "",
    "## Risk Register",
    "",
    "- Blocking questions can invalidate the plan if not resolved before task generation.",
    "- Spec coverage can drift if future specs are added without re-planning.",
    "- Architecture should remain minimal to avoid implementing unstated requirements.",
    "",
    "## Test Strategy",
    "",
    "Validate generated tasks against spec IDs, run type checks for command/tool code, and execute focused tests for planning, activation, and mirror regeneration.",
    "",
    "## Spec Coverage",
    "",
    ...coverageLines,
    ""
  ].join("\n");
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

function hasSection(body: string, title: string): boolean {
  return new RegExp(`^##\\s+${escapeRegExp(title)}\\s*$`, "im").test(body);
}

function hasNonEmptyBullets(body: string, title: string): boolean {
  return /^-\s+\S/m.test(sectionBody(body, title));
}

function sectionBody(body: string, title: string): string {
  const lines = body.split(/\r?\n/);
  const heading = new RegExp(`^##\\s+${escapeRegExp(title)}\\s*$`, "i");
  const start = lines.findIndex((line) => heading.test(line));
  if (start === -1) return "";
  const collected: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^##\s+/.test(line)) break;
    collected.push(line);
  }
  return collected.join("\n");
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.trim() !== ""))];
}

/**
 * Normalises the plan's declared dependencies.
 *
 * Dependencies are never inferred: with no declaration the map is absent, and
 * `/hf-tasks` refuses a multi-task plan rather than inventing an order. A
 * complete declaration is validated strictly. A partial declaration is the
 * re-plan inheritance path: entries for specs that no longer exist are
 * dropped, unknown edges are dropped, and a new spec simply has no entry yet.
 */
function resolveTaskDependencies(
  specIds: readonly string[],
  declared: Record<string, string[]> | undefined,
  options: { requireComplete: boolean }
): Record<string, string[]> | undefined {
  if (declared === undefined) return undefined;

  const known = new Set(specIds);
  if (options.requireComplete) {
    const missing = specIds.filter((id) => !(id in declared));
    if (missing.length > 0) {
      throw new Error(`taskDependencies is missing an entry for: ${missing.join(", ")}`);
    }
    for (const id of Object.keys(declared)) {
      if (!known.has(id)) throw new Error(`taskDependencies names ${id}, which is not a related spec`);
    }
  }

  const retained: Record<string, string[]> = {};
  for (const [id, dependencies] of Object.entries(declared)) {
    if (!known.has(id)) {
      if (options.requireComplete) throw new Error(`taskDependencies names ${id}, which is not a related spec`);
      continue;
    }
    const filtered: string[] = [];
    for (const dependency of dependencies) {
      if (dependency === id) throw new Error(`taskDependencies for ${id} names itself`);
      if (!known.has(dependency)) {
        if (options.requireComplete) throw new Error(`taskDependencies for ${id} names ${dependency}, which is not a related spec`);
        continue;
      }
      filtered.push(dependency);
    }
    retained[id] = unique(filtered).sort((left, right) => specIds.indexOf(left) - specIds.indexOf(right));
  }

  const cycle = findDependencyCycle(retained);
  if (cycle !== null) throw new Error(`taskDependencies contains a cycle: ${cycle.join(" → ")}`);

  return retained;
}

/** Returns the ids of one dependency cycle, or null when the graph is acyclic. */
function findDependencyCycle(dependencies: Record<string, readonly string[]>): string[] | null {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];
  const visit = (id: string): string[] | null => {
    if (visited.has(id)) return null;
    if (visiting.has(id)) return [...stack.slice(stack.indexOf(id)), id];
    visiting.add(id);
    stack.push(id);
    for (const dependency of dependencies[id] ?? []) {
      const cycle = visit(dependency);
      if (cycle !== null) return cycle;
    }
    stack.pop();
    visiting.delete(id);
    visited.add(id);
    return null;
  };
  for (const id of Object.keys(dependencies)) {
    const cycle = visit(id);
    if (cycle !== null) return cycle;
  }
  return null;
}

function dependencyLines(frontmatter: PlanFrontmatter): string[] {
  const declared = frontmatter.task_dependencies;
  if (declared === undefined) return ["- No task dependency declaration; `/hf-tasks` refuses a multi-task plan."];
  return frontmatter.related_specs.map((id) => {
    const dependencies = declared[id] ?? [];
    return dependencies.length === 0 ? `- ${id}: independent` : `- ${id}: after ${dependencies.join(", ")}`;
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
