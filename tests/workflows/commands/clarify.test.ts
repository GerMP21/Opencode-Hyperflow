import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState, type QuestionFrontmatter, type SpecFrontmatter } from "../../../src/core/schemas/index.js";
import { runClarifyCommand } from "../../../src/workflows/commands/clarify.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runClarifyCommand", () => {
  it("resolves questions into traceable decisions and links affected specs", async () => {
    const root = await blockedProject("clarify");
    await writeFile(join(root, "answers.json"), JSON.stringify({ answers: { "Q-0001": "Use story points." } }), "utf8");

    const result = await runClarifyCommand({ target: root, answerFile: "answers.json" });

    expect(result.ok).toBe(true);
    expect(result.resolved).toHaveLength(1);
    expect(result.unresolved).toEqual([]);
    expect(result.kernel.phaseAfter).toBe("SPEC_CONFIRMED");
    await expect(readFile(join(root, ".hyperflow", "questions", "Q-0001.md"), "utf8")).resolves.toContain('resolved_by: "DEC-0001"');
    const decision = await readFile(join(root, ".hyperflow", "decisions", "DEC-0001.md"), "utf8");
    expect(decision).toContain("Source question: .hyperflow/questions/Q-0001.md");
    await expect(readFile(join(root, ".hyperflow", "specs", "SPEC-0001.md"), "utf8")).resolves.toContain('related_decisions: ["DEC-0001"]');
  });
});

async function blockedProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  await repository.writeState({ ...createInitialState(name, now), phase: "SPEC_BLOCKED", project: { name, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: "detected" }, artifactCounters: { spec: 1, question: 1, decision: 0, plan: 0 } });
  const spec: SpecFrontmatter = { id: "SPEC-0001", title: "Estimate tasks", type: "feature", status: "draft", source: "prd.md#requirements", related_questions: ["Q-0001"], related_decisions: [], acceptance_criteria: ["Estimates exist."], edge_cases: [] };
  const question: QuestionFrontmatter = { id: "Q-0001", title: "Choose estimate unit", status: "unresolved", blocks: ["SPEC-0001"], reason: "Estimate unit is ambiguous.", answer: null, resolved_by: null };
  await repository.writeSpec({ frontmatter: spec, body: "# Estimate tasks\n" });
  await repository.writeQuestion({ frontmatter: question, body: "# Choose estimate unit\n" });
  return root;
}
