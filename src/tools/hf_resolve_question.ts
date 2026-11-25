import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { ArtifactRepository } from "../core/artifacts/index.js";
import { invalidateApprovalsForProjectSpecChange } from "../core/workflow/approvals.js";
import { DecisionFrontmatterSchema, SpecFrontmatterSchema, type DecisionFrontmatter, type QuestionFrontmatter, type SpecFrontmatter } from "../core/schemas/index.js";

export interface ResolveQuestionInput {
  targetDir: string;
  questionId: string;
  answer: string;
  rationale?: string | null;
}

export interface ResolveQuestionResult {
  ok: boolean;
  questionId: string;
  decisionId: string;
  affectedSpecs: string[];
}

export async function hf_resolve_question(input: ResolveQuestionInput): Promise<ResolveQuestionResult> {
  const root = resolve(input.targetDir);
  const answer = input.answer.trim();
  if (answer === "") {
    throw new Error(`Cannot resolve ${input.questionId}: answer is empty.`);
  }

  const repository = new ArtifactRepository(root);
  const question = await repository.readQuestion(input.questionId);
  if (question === null) {
    throw new Error(`Question not found: ${input.questionId}`);
  }

  const decisionId = await repository.allocateId("decision");
  const affectedSpecs = await specsReferencingQuestion(root, input.questionId);
  const frontmatter: DecisionFrontmatter = DecisionFrontmatterSchema.parse({
    id: decisionId,
    title: `Resolve ${input.questionId}: ${question.frontmatter.title}`,
    status: "accepted",
    context: `Answer recorded for ${input.questionId}.`,
    decision: answer,
    consequences: [input.rationale?.trim() || `Question ${input.questionId} is now resolved and planning may use this answer.`],
    related_specs: affectedSpecs.map((spec) => spec.frontmatter.id),
    resolved_questions: [input.questionId],
    supersedes: []
  });
  const body = renderDecisionBody(frontmatter, question.frontmatter, answer, input.rationale ?? null);
  await repository.writeDecision({ frontmatter, body });
  await repository.writeQuestion({
    frontmatter: { ...question.frontmatter, status: "resolved", answer, resolved_by: decisionId },
    body: appendResolution(question.body, decisionId, answer)
  });

  for (const spec of affectedSpecs) {
    await repository.writeSpec({
      frontmatter: { ...spec.frontmatter, related_decisions: unique([...spec.frontmatter.related_decisions, decisionId]) },
      body: spec.body
    });
  }
  if (affectedSpecs.length > 0) {
    const state = await repository.readState();
    if (state !== null) await repository.writeState(invalidateApprovalsForProjectSpecChange(state));
  }

  return { ok: true, questionId: input.questionId, decisionId, affectedSpecs: affectedSpecs.map((spec) => spec.frontmatter.id) };
}

async function specsReferencingQuestion(root: string, questionId: string): Promise<Array<{ frontmatter: SpecFrontmatter; body: string }>> {
  const directory = join(root, ".hyperflow", "specs");
  const entries = await readdir(directory).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  });
  const specs: Array<{ frontmatter: SpecFrontmatter; body: string }> = [];
  for (const entry of entries.filter((name) => name.endsWith(".md")).sort()) {
    const raw = await readFile(join(directory, entry), "utf8");
    const parsed = parseMarkdown(raw);
    const frontmatter = SpecFrontmatterSchema.parse(parsed.frontmatter);
    if (frontmatter.related_questions.includes(questionId)) {
      specs.push({ frontmatter, body: parsed.body });
    }
  }
  return specs;
}

function renderDecisionBody(frontmatter: DecisionFrontmatter, question: QuestionFrontmatter, answer: string, rationale: string | null): string {
  return [
    `# ${frontmatter.title}`,
    "",
    `Source question: .hyperflow/questions/${question.id}.md`,
    "",
    "## Question",
    "",
    question.title,
    "",
    "## Decision",
    "",
    answer,
    "",
    "## Rationale",
    "",
    rationale?.trim() || question.reason || "Answer supplied through hf-clarify.",
    ""
  ].join("\n");
}

function appendResolution(body: string, decisionId: string, answer: string): string {
  const normalized = body.endsWith("\n") ? body : `${body}\n`;
  return `${normalized}\n## Resolution\n\nDecision: ${decisionId}\n\nAnswer: ${answer}\n`;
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

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
