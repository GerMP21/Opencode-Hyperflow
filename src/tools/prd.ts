import { readFile, readdir } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";

import { detectStack, promptForStack, type StackDetection } from "../adapters/stack-detection.js";
import { ArtifactRepository, atomicWriteFile, atomicWriteJson, type MarkdownArtifact } from "../core/artifacts/index.js";
import { DecisionFrontmatterSchema, QuestionFrontmatterSchema, SpecFrontmatterSchema, type DecisionFrontmatter, type QuestionFrontmatter, type SpecFrontmatter } from "../core/schemas/index.js";
import { describeWorkspaceBoundary, findRepositoryByName, findRepositoryContainingPath, loadWorkspace } from "../core/workspace.js";
import {
  invalidateApprovalsForProjectSpecChange,
  invalidatePlanApprovalForDecisionChange,
  projectSpecWriteRefusal
} from "../core/workflow/approvals.js";

export interface PrdSection {
  id: string;
  title: string;
  level: number;
  content: string;
  source: string;
}

export interface PrdIndexEntry {
  id: string;
  title: string;
  source: string;
  generatedArtifacts: string[];
}

export interface PrdIndex {
  sourcePath: string;
  /** The registered repository the PRD was read from; null when an explicit allowance admitted it. */
  repository?: string | null;
  ingestedAt: string;
  sections: PrdIndexEntry[];
  artifacts: {
    specs: string[];
    questions: string[];
    decisions: string[];
  };
  stack: Pick<StackDetection, "status" | "languages" | "frameworks" | "packageManager" | "questions">;
}

export interface IngestPrdOptions {
  targetDir: string;
  prdPath: string;
  allowExternalPrd?: boolean;
}

export interface IngestPrdResult {
  raw: string;
  sourcePath: string;
  sourceRelativePath: string;
  /** The registered repository the PRD was read from; null when an explicit allowance admitted it. */
  repository: string | null;
  sections: PrdSection[];
  summaryPath: string;
  indexPath: string;
}

export interface AtomizePrdOptions {
  targetDir: string;
  sourcePath: string;
  sourceRelativePath: string;
  raw: string;
  sections: readonly PrdSection[];
}

export interface AtomizePrdResult {
  specs: WrittenArtifact[];
  questions: WrittenArtifact[];
  decisions: WrittenArtifact[];
  index: PrdIndex;
  validation: SpecValidationResult;
}

export interface WrittenArtifact {
  id: string;
  path: string;
  title: string;
  source: string | null;
}

export interface AtomicSpecInput {
  targetDir: string;
  title: string;
  type?: SpecFrontmatter["type"];
  source?: string | null;
  acceptanceCriteria?: string[];
  edgeCases?: string[];
  relatedQuestions?: string[];
  relatedDecisions?: string[];
  /** Registered repository this spec belongs to; the primary when absent. */
  repo?: string;
  body?: string;
}

export interface AtomicQuestionInput {
  targetDir: string;
  title: string;
  reason?: string | null;
  blocks?: string[];
  body?: string;
}

export interface AtomicDecisionInput {
  targetDir: string;
  title: string;
  context?: string | null;
  decision?: string | null;
  consequences?: string[];
  relatedSpecs?: string[];
  resolvedQuestions?: string[];
  body?: string;
  /** Decisions this one explicitly supersedes (the conflict is declared). */
  supersedes?: string[];
  /** Optional explicit subject used for conflict detection when the title is not the subject. */
  subject?: string | null;
}

export interface DecisionWriteResult extends WrittenArtifact {
  /** Every decision id linked from the new decision's `supersedes` list. */
  supersedes: string[];
  /** Existing decisions whose status was changed to `superseded`. */
  superseded: string[];
  /** Explicit declaration errors and conflicts detected without being declared. */
  warnings: string[];
}

export interface SpecValidationResult {
  ok: boolean;
  specCount: number;
  errors: string[];
  warnings: string[];
}

interface ArtifactWithPath<TFrontmatter> extends MarkdownArtifact<TFrontmatter> {
  path: string;
}

interface DraftSpec {
  title: string;
  type: SpecFrontmatter["type"];
  source: string;
  body: string;
  acceptanceCriteria: string[];
  edgeCases: string[];
  sectionId: string;
}

interface DraftQuestion {
  title: string;
  reason: string;
  body: string;
  sectionId: string;
}

interface DraftDecision {
  title: string;
  context: string;
  decision: string;
  consequences: string[];
  body: string;
  sectionId: string;
}

const ambiguousPattern = /\b(tbd|todo|unclear|unknown|maybe|possibly|optional|not sure|to be decided|open question|should we|could|might|depends)\b|\?/i;
const decisionPattern = /\b(decision|decided|choose|chosen|use|uses|using|must use|will use|selected|standardize on|postgres|mysql|sqlite|mongodb|react|vue|svelte|next\.js|express|fastify|django|fastapi|typescript|javascript|python|go|rust)\b/i;
const specHeadingPattern = /\b(requirement|feature|goal|user|persona|acceptance|criteria|non-goal|constraint|risk|assumption|scope|behavior|edge case)\b/i;

export async function hf_ingest_prd(options: IngestPrdOptions): Promise<IngestPrdResult> {
  const targetDir = resolve(options.targetDir);
  const sourcePath = resolve(targetDir, normalizePrdInputPath(options.prdPath));
  // The boundary is the set of registered repositories, not the project root
  // alone: a PRD kept in a secondary repository is still the project's PRD.
  // Without a manifest the only registered repository is the root, so a
  // single-repository project keeps the original policy.
  const workspace = await loadWorkspace(targetDir);
  const owner = findRepositoryContainingPath(workspace, sourcePath);
  if (options.allowExternalPrd !== true && owner === undefined) {
    throw new Error(
      `PRD path rejected by path traversal policy: ${options.prdPath} is outside every registered repository (${describeWorkspaceBoundary(workspace)}).`
    );
  }
  const repository = owner?.name ?? null;

  const raw = await readFile(sourcePath, "utf8");
  const sourceRelativePath = normalizeRepoRelativePath(targetDir, sourcePath);
  const sections = parsePrdSections(raw, sourceRelativePath);
  const prdDir = join(targetDir, ".hyperflow", "prd");
  const sourceOutputPath = join(prdDir, "source.md");
  const summaryPath = join(prdDir, "extracted-summary.md");
  const indexPath = join(prdDir, "index.json");

  await atomicWriteFile(sourceOutputPath, raw.endsWith("\n") ? raw : `${raw}\n`);
  await atomicWriteFile(summaryPath, renderSummary(sections));
  await atomicWriteJson(indexPath, {
    sourcePath: sourceRelativePath,
    repository,
    ingestedAt: new Date().toISOString(),
    sections: sections.map((section) => ({ id: section.id, title: section.title, source: section.source, generatedArtifacts: [] })),
    artifacts: { specs: [], questions: [], decisions: [] },
    stack: { status: "unknown", languages: [], frameworks: [], packageManager: null, questions: [] }
  });

  return {
    raw,
    sourcePath,
    sourceRelativePath,
    repository,
    sections,
    summaryPath,
    indexPath
  };
}

export async function hf_atomize_prd(options: AtomizePrdOptions): Promise<AtomizePrdResult> {
  const targetDir = resolve(options.targetDir);
  const repository = new ArtifactRepository(targetDir);
  const drafts = draftArtifacts(options.sections, options.raw);
  const specs: WrittenArtifact[] = [];
  const questions: WrittenArtifact[] = [];
  const decisions: WrittenArtifact[] = [];
  const generatedBySection = new Map<string, string[]>();

  for (const draft of drafts.questions) {
    const question = await hf_write_atomic_question({ targetDir, title: draft.title, reason: draft.reason, body: draft.body });
    questions.push(question);
    appendGenerated(generatedBySection, draft.sectionId, question.id);
  }

  for (const draft of drafts.decisions) {
    const decision = await hf_write_atomic_decision({ targetDir, title: draft.title, context: draft.context, decision: draft.decision, consequences: draft.consequences, body: draft.body });
    decisions.push(decision);
    appendGenerated(generatedBySection, draft.sectionId, decision.id);
  }

  for (const draft of drafts.specs) {
    const relatedQuestions = questions.filter((question) => question.source === draft.source).map((question) => question.id);
    const relatedDecisions = decisions.filter((decision) => decision.source === draft.source).map((decision) => decision.id);
    const spec = await hf_write_atomic_spec({
      targetDir,
      title: draft.title,
      type: draft.type,
      source: draft.source,
      acceptanceCriteria: draft.acceptanceCriteria,
      edgeCases: draft.edgeCases,
      relatedQuestions,
      relatedDecisions,
      body: draft.body
    });
    specs.push(spec);
    appendGenerated(generatedBySection, draft.sectionId, spec.id);
  }

  if (specs.length === 0) {
    const fallback = await hf_write_atomic_spec({
      targetDir,
      title: titleFromText(options.raw) || "Captured product intent",
      type: "feature",
      source: `${options.sourceRelativePath}#document`,
      acceptanceCriteria: ["Product intent is reviewed and converted into implementation-ready requirements."],
      body: ["# Captured product intent", "", options.raw.trim()].join("\n")
    });
    specs.push(fallback);
  }

  const stack = await detectStack(targetDir);
  if (stack.status === "unknown" && !questions.some((question) => question.title === "Select project stack")) {
    const stackQuestion = await promptForStack(targetDir, repository);
    questions.push({ id: stackQuestion.id, path: stackQuestion.path, title: stackQuestion.title, source: null });
  }

  const index: PrdIndex = {
    sourcePath: options.sourceRelativePath,
    ingestedAt: new Date().toISOString(),
    sections: options.sections.map((section) => ({
      id: section.id,
      title: section.title,
      source: section.source,
      generatedArtifacts: generatedBySection.get(section.id) ?? []
    })),
    artifacts: { specs: specs.map((spec) => spec.id), questions: questions.map((question) => question.id), decisions: decisions.map((decision) => decision.id) },
    stack: { status: stack.status, languages: stack.languages, frameworks: stack.frameworks, packageManager: stack.packageManager, questions: stack.questions }
  };
  await atomicWriteJson(join(targetDir, ".hyperflow", "prd", "index.json"), index);
  const validation = await hf_validate_specs({ targetDir });
  return { specs, questions, decisions, index, validation };
}

export async function hf_write_atomic_spec(input: AtomicSpecInput): Promise<WrittenArtifact> {
  const root = resolve(input.targetDir);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  if (state === null) {
    throw new Error("Cannot write a project specification before initialization: missing .hyperflow/state.json. Run /hf-init.");
  }
  const refusal = projectSpecWriteRefusal(state);
  if (refusal !== null) throw new Error(refusal);
  if (input.repo !== undefined) {
    const workspace = await loadWorkspace(root);
    if (findRepositoryByName(workspace, input.repo) === undefined) {
      throw new Error(`Unknown repository "${input.repo}". Registered repositories: ${workspace.repositories.map((entry) => entry.name).join(", ")}.`);
    }
  }
  const id = await repository.allocateId("spec");
  const frontmatter: SpecFrontmatter = SpecFrontmatterSchema.parse({
    id,
    title: input.title.trim(),
    type: input.type ?? "feature",
    status: "draft",
    source: input.source ?? null,
    related_questions: input.relatedQuestions ?? [],
    related_decisions: input.relatedDecisions ?? [],
    acceptance_criteria: input.acceptanceCriteria ?? [],
    edge_cases: input.edgeCases ?? [],
    ...(input.repo === undefined ? {} : { repo: input.repo })
  });
  const artifact = await repository.writeSpec({ frontmatter, body: input.body ?? defaultSpecBody(frontmatter) });
  // Re-read after the write: allocating the id updated the artifact counters,
  // and writing the pre-read state would discard that increment.
  const latest = await repository.readState();
  if (latest !== null) {
    const invalidated = invalidateApprovalsForProjectSpecChange(latest);
    if (invalidated !== latest) await repository.writeState(invalidated);
  }
  return written(root, "specs", artifact.frontmatter.id, artifact.frontmatter.title, artifact.frontmatter.source);
}

export async function hf_write_atomic_question(input: AtomicQuestionInput): Promise<WrittenArtifact> {
  const repository = new ArtifactRepository(resolve(input.targetDir));
  const id = await repository.allocateId("question");
  const frontmatter: QuestionFrontmatter = QuestionFrontmatterSchema.parse({
    id,
    title: input.title.trim(),
    status: "unresolved",
    blocks: input.blocks ?? [],
    reason: input.reason ?? "Requirement is ambiguous and needs clarification.",
    answer: null,
    resolved_by: null
  });
  const artifact = await repository.writeQuestion({ frontmatter, body: input.body ?? defaultQuestionBody(frontmatter) });
  return written(resolve(input.targetDir), "questions", artifact.frontmatter.id, artifact.frontmatter.title, null);
}

export async function hf_write_atomic_decision(input: AtomicDecisionInput): Promise<DecisionWriteResult> {
  const root = resolve(input.targetDir);
  const repository = new ArtifactRepository(root);
  const existing = await readDecisionArtifacts(root);
  const existingById = new Map(existing.map((decision) => [decision.frontmatter.id, decision]));
  const title = input.title.trim();
  const resolution = input.decision ?? title;
  const subject = normalizeSubject(input.subject ?? title);
  const warnings: string[] = [];

  const declared: string[] = [];
  for (const id of unique(input.supersedes ?? [])) {
    if (existingById.has(id)) {
      declared.push(id);
    } else {
      warnings.push(`Supersede target ${id} not found; the link was not recorded.`);
    }
  }

  // Detection rule: an existing accepted decision conflicts when it has the
  // same normalized subject and its resolution opposes the new resolution
  // (opposite polarity, an explicit "instead of"/"avoid" phrasing, or two
  // alternatives from the same option group). Detected conflicts are linked
  // and reported; the caller does not have to declare them.
  const detected: string[] = [];
  for (const decision of existing) {
    if (decision.frontmatter.status !== "accepted" || declared.includes(decision.frontmatter.id)) continue;
    if (normalizeSubject(decision.frontmatter.title) !== subject) continue;
    const previousResolution = decision.frontmatter.decision ?? decision.frontmatter.title;
    if (!opposes(resolution, previousResolution)) continue;
    detected.push(decision.frontmatter.id);
    warnings.push(
      `Detected conflict with ${decision.frontmatter.id} (same subject "${title}", opposite resolution); recording supersede link.`
    );
  }

  const supersedes = unique([...declared, ...detected]);
  const id = await repository.allocateId("decision");
  const frontmatter: DecisionFrontmatter = DecisionFrontmatterSchema.parse({
    id,
    title,
    status: "accepted",
    context: input.context ?? null,
    decision: input.decision ?? title,
    consequences: input.consequences ?? ["Implementation should follow this PRD decision unless superseded."],
    related_specs: input.relatedSpecs ?? [],
    resolved_questions: input.resolvedQuestions ?? [],
    supersedes
  });
  const artifact = await repository.writeDecision({ frontmatter, body: input.body ?? defaultDecisionBody(frontmatter) });

  for (const supersededId of supersedes) {
    const previous = existingById.get(supersededId);
    if (previous === undefined || previous.frontmatter.status === "superseded") continue;
    await repository.writeDecision({
      frontmatter: { ...previous.frontmatter, status: "superseded" },
      body: previous.body
    });
  }

  // A decision changes the assumptions the plan was approved against. The
  // spec set did not change, so only the plan approval is cleared.
  const state = await repository.readState();
  if (state !== null) {
    const invalidated = invalidatePlanApprovalForDecisionChange(state);
    if (invalidated !== state) await repository.writeState(invalidated);
  }

  return { ...written(root, "decisions", artifact.frontmatter.id, artifact.frontmatter.title, null), supersedes, superseded: supersedes, warnings };
}

export async function hf_validate_specs(options: { targetDir: string }): Promise<SpecValidationResult> {
  const root = resolve(options.targetDir);
  const specDir = join(root, ".hyperflow", "specs");
  const questionIds = await markdownIds(join(root, ".hyperflow", "questions"));
  const decisionIds = await markdownIds(join(root, ".hyperflow", "decisions"));
  const entries = await readdir(specDir).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  });
  const errors: string[] = [];
  const warnings: string[] = [];
  let specCount = 0;

  for (const entry of entries.filter((name) => name.endsWith(".md")).sort()) {
    specCount += 1;
    const path = join(specDir, entry);
    const raw = await readFile(path, "utf8");
    const parsed = parseMarkdown(raw);
    const spec = SpecFrontmatterSchema.safeParse(parsed.frontmatter);
    if (!spec.success) {
      errors.push(`${entry}: ${spec.error.issues.map((issue) => issue.message).join(", ")}`);
      continue;
    }
    if (spec.data.acceptance_criteria.length === 0 && !/acceptance criteria unavailable|not applicable/i.test(parsed.body)) {
      errors.push(`${entry}: missing acceptance criteria or explicit reason why not`);
    }
    for (const questionId of spec.data.related_questions) {
      if (!questionIds.has(questionId)) errors.push(`${entry}: missing related question ${questionId}`);
    }
    for (const decisionId of spec.data.related_decisions) {
      if (!decisionIds.has(decisionId)) warnings.push(`${entry}: related decision ${decisionId} is not present`);
    }
  }

  if (specCount === 0) {
    errors.push("No atomic specs found in .hyperflow/specs.");
  }

  return { ok: errors.length === 0, specCount, errors, warnings };
}

export function parsePrdSections(markdown: string, sourcePath: string): PrdSection[] {
  const lines = markdown.split(/\r?\n/);
  const sections: PrdSection[] = [];
  let current: { title: string; level: number; lines: string[] } | null = null;
  const fallbackLines: string[] = [];

  for (const line of lines) {
    const heading = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (heading !== null) {
      if (current !== null) sections.push(sectionFrom(current, sourcePath, sections.length + 1));
      current = { title: heading[2] ?? "Section", level: heading[1]?.length ?? 1, lines: [] };
      continue;
    }
    if (current === null) {
      fallbackLines.push(line);
    } else {
      current.lines.push(line);
    }
  }

  if (current !== null) sections.push(sectionFrom(current, sourcePath, sections.length + 1));
  if (sections.length === 0 && fallbackLines.join("\n").trim() !== "") {
    sections.push({ id: "document", title: titleFromText(markdown) || "Product intent", level: 1, content: fallbackLines.join("\n").trim(), source: `${sourcePath}#document` });
  }
  return sections;
}

function draftArtifacts(sections: readonly PrdSection[], raw: string): { specs: DraftSpec[]; questions: DraftQuestion[]; decisions: DraftDecision[] } {
  const specs: DraftSpec[] = [];
  const questions: DraftQuestion[] = [];
  const decisions: DraftDecision[] = [];
  for (const section of sections) {
    const lines = meaningfulLines(section.content);
    if (section.content.trim() === "") continue;
    if (specHeadingPattern.test(section.title) || lines.some((line) => /^[-*]\s+/.test(line))) {
      specs.push({
        title: normalizeTitle(section.title),
        type: inferSpecType(section.title),
        source: section.source,
        body: renderSpecBody(section),
        acceptanceCriteria: extractAcceptanceCriteria(section),
        edgeCases: extractEdgeCases(section),
        sectionId: section.id
      });
    }
    for (const line of lines.filter((candidate) => ambiguousPattern.test(candidate)).slice(0, 5)) {
      questions.push({
        title: questionTitle(line, section.title),
        reason: `Ambiguous wording found in ${section.source}.`,
        body: [`# ${questionTitle(line, section.title)}`, "", `Source: ${section.source}`, "", line].join("\n"),
        sectionId: section.id
      });
    }
    if (/decision|technology|stack|architecture|database|framework/i.test(section.title) || lines.some((line) => decisionPattern.test(line))) {
      const explicit = lines.find((line) => decisionPattern.test(line)) ?? section.title;
      decisions.push({
        title: decisionTitle(explicit, section.title),
        context: `Extracted from ${section.source}.`,
        decision: trimBullet(explicit),
        consequences: ["Implementation should remain consistent with the PRD source section."],
        body: [`# ${decisionTitle(explicit, section.title)}`, "", `Source: ${section.source}`, "", section.content.trim()].join("\n"),
        sectionId: section.id
      });
    }
  }
  if (specs.length === 0 && raw.trim() !== "") {
    const source = sections[0]?.source ?? "source.md#document";
    specs.push({
      title: titleFromText(raw) || "Captured product intent",
      type: "feature",
      source,
      body: ["# Captured product intent", "", raw.trim()].join("\n"),
      acceptanceCriteria: ["Captured product intent is reviewed before planning."],
      edgeCases: [],
      sectionId: sections[0]?.id ?? "document"
    });
  }
  return { specs, questions, decisions };
}

function sectionFrom(current: { title: string; level: number; lines: string[] }, sourcePath: string, index: number): PrdSection {
  const id = slug(current.title) || `section-${index}`;
  return { id, title: current.title.trim(), level: current.level, content: current.lines.join("\n").trim(), source: `${sourcePath}#${id}` };
}

function renderSummary(sections: readonly PrdSection[]): string {
  const lines = ["# Extracted PRD Summary", ""];
  for (const section of sections) {
    lines.push(`## ${section.title}`, "", firstSentences(section.content), "");
  }
  return lines.join("\n");
}

function renderSpecBody(section: PrdSection): string {
  return [`# ${normalizeTitle(section.title)}`, "", `Source: ${section.source}`, "", section.content.trim(), ""].join("\n");
}

function defaultSpecBody(frontmatter: SpecFrontmatter): string {
  const criteria = frontmatter.acceptance_criteria.length === 0 ? ["Acceptance criteria unavailable; clarify before implementation."] : frontmatter.acceptance_criteria;
  return [`# ${frontmatter.title}`, "", `Source: ${frontmatter.source ?? "unspecified"}`, "", "## Acceptance Criteria", "", ...criteria.map((criterion) => `- ${criterion}`), ""].join("\n");
}

function defaultQuestionBody(frontmatter: QuestionFrontmatter): string {
  return [`# ${frontmatter.title}`, "", frontmatter.reason ?? "Clarification required.", ""].join("\n");
}

function defaultDecisionBody(frontmatter: DecisionFrontmatter): string {
  return [`# ${frontmatter.title}`, "", frontmatter.context ?? "No context provided.", "", "## Decision", "", frontmatter.decision ?? frontmatter.title, ""].join("\n");
}

function parseMarkdown(markdown: string): MarkdownArtifact<Record<string, unknown>> {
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

async function markdownIds(directory: string): Promise<Set<string>> {
  const entries = await readdir(directory).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  });
  return new Set(entries.filter((entry) => entry.endsWith(".md")).map((entry) => entry.slice(0, -3)));
}

function extractAcceptanceCriteria(section: PrdSection): string[] {
  const criteria = meaningfulLines(section.content).filter((line) => /accept|given|when|then|must|should|required|success|works/i.test(line) && !ambiguousPattern.test(line));
  if (criteria.length > 0) return criteria.map(trimBullet).slice(0, 8);
  if (/non[- ]?goal|risk|assumption/i.test(section.title)) return [`${section.title} is documented and considered during planning.`];
  return ["Behavior described in the source section is satisfied."];
}

function extractEdgeCases(section: PrdSection): string[] {
  return meaningfulLines(section.content).filter((line) => /edge|error|empty|invalid|failure|fallback|risk/i.test(line)).map(trimBullet).slice(0, 5);
}

function inferSpecType(title: string): SpecFrontmatter["type"] {
  if (/non[- ]?goal/i.test(title)) return "non_goal";
  if (/constraint/i.test(title)) return "constraint";
  if (/quality|performance|security|accessibility/i.test(title)) return "quality";
  if (/bug|fix/i.test(title)) return "bugfix";
  if (/refactor/i.test(title)) return "refactor";
  return "feature";
}

function meaningfulLines(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
}

function firstSentences(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized === "") return "No prose content extracted.";
  return normalized.length > 300 ? `${normalized.slice(0, 297)}...` : normalized;
}

function normalizeTitle(title: string): string {
  return title.replace(/^\d+(\.\d+)*\s*/, "").trim() || "Untitled spec";
}

function questionTitle(line: string, sectionTitle: string): string {
  const trimmed = trimBullet(line).replace(/\?+$/, "");
  return trimmed.length > 8 && trimmed.length <= 80 ? trimmed : `Clarify ${normalizeTitle(sectionTitle)}`;
}

function decisionTitle(line: string, sectionTitle: string): string {
  const trimmed = trimBullet(line).replace(/[.:]$/, "");
  return trimmed.length > 8 && trimmed.length <= 80 ? trimmed : normalizeTitle(sectionTitle);
}

function titleFromText(text: string): string | null {
  const heading = /^#\s+(.+)$/m.exec(text);
  if (heading?.[1] !== undefined) return normalizeTitle(heading[1]);
  const first = meaningfulLines(text)[0];
  return first === undefined ? null : trimBullet(first).slice(0, 80);
}

function trimBullet(line: string): string {
  return line.replace(/^[-*]\s+/, "").replace(/^\d+[.)]\s+/, "").trim();
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

async function readDecisionArtifacts(root: string): Promise<Array<ArtifactWithPath<DecisionFrontmatter>>> {
  const directory = join(root, ".hyperflow", "decisions");
  const entries = await readdir(directory).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  });
  const artifacts: Array<ArtifactWithPath<DecisionFrontmatter>> = [];
  for (const entry of entries.filter((name) => name.endsWith(".md")).sort()) {
    const path = join(directory, entry);
    const parsed = parseMarkdown(await readFile(path, "utf8"));
    artifacts.push({ frontmatter: DecisionFrontmatterSchema.parse(parsed.frontmatter), body: parsed.body, path });
  }
  return artifacts;
}

const negationPattern = /\b(no|not|never|avoid|without|forbid|forbidden|disable|disabled|exclude|excluded|reject|rejected|remove|removed)\b/;

const opposingPairs: Array<[RegExp, RegExp]> = [
  [/\b(use|adopt|enable|allow|include|accept|add|keep)\b/, /\b(avoid|disable|forbid|exclude|reject|remove|delete)\b/],
  [/\bsync\b/, /\basync\b/]
];

/** Alternatives: two different members of the same group are opposing resolutions. */
const optionGroups: string[][] = [
  ["postgres", "postgresql", "mysql", "sqlite", "mongodb"],
  ["node", "deno", "bun"],
  ["express", "fastapi", "django", "rails", "spring"],
  ["react", "vue", "svelte", "angular"],
  ["rest", "graphql"],
  ["monolith", "microservice", "microservices"],
  ["typescript", "javascript"],
  ["vitest", "jest"]
];

function normalizeSubject(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^(use|prefer|choose|adopt|select|decision on|decision)\s+/, "")
    .trim();
}

function normalizeResolution(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function opposes(next: string, previous: string): boolean {
  const a = normalizeResolution(next);
  const b = normalizeResolution(previous);
  if (a === "" || b === "" || a === b) return false;

  if (negationPattern.test(a) !== negationPattern.test(b)) return true;
  if (/\binstead of\b|\brather than\b/.test(a) || /\binstead of\b|\brather than\b/.test(b)) return true;

  for (const [left, right] of opposingPairs) {
    if ((left.test(a) && right.test(b)) || (right.test(a) && left.test(b))) return true;
  }

  const wordsA = new Set(a.split(" "));
  const wordsB = new Set(b.split(" "));
  for (const group of optionGroups) {
    const alternativesA = group.filter((token) => wordsA.has(token));
    const alternativesB = group.filter((token) => wordsB.has(token));
    if (alternativesA.length > 0 && alternativesB.length > 0 && !alternativesA.some((token) => alternativesB.includes(token))) {
      return true;
    }
  }
  return false;
}

function normalizePrdInputPath(path: string): string {
  return isAbsolute(path) ? path : path.replace(/\\/g, "/");
}

function normalizeRepoRelativePath(root: string, path: string): string {
  const relativePath = relative(root, path).split("/").join("/");
  return relativePath === "" ? basename(path) : relativePath.split("\\").join("/");
}

function appendGenerated(map: Map<string, string[]>, sectionId: string, id: string): void {
  map.set(sectionId, [...(map.get(sectionId) ?? []), id]);
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.trim() !== ""))];
}

function written(root: string, directory: "specs" | "questions" | "decisions", id: string, title: string, source: string | null): WrittenArtifact {
  return { id, path: join(root, ".hyperflow", directory, `${id}.md`), title, source };
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
