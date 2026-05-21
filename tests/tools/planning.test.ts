import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState, type QuestionFrontmatter, type SpecFrontmatter } from "../../src/core/schemas/index.js";
import { hf_activate_plan, hf_validate_plan, hf_write_plan } from "../../src/tools/planning.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("planning tools", () => {
  it("creates a plan with spec mappings and validates architecture, risks, and mirror activation", async () => {
    const root = await projectWithSpec("tools-valid");

    const plan = await hf_write_plan({ targetDir: root });
    const validation = await hf_validate_plan({ targetDir: root, planId: plan.id });
    const activation = await hf_activate_plan({ targetDir: root, planId: plan.id });

    expect(plan.id).toBe("PLAN-0001");
    expect(validation).toMatchObject({ ok: true, coverage: 1, unmappedSpecs: [] });
    expect(activation).toMatchObject({ ok: true, planId: "PLAN-0001", previousPlanId: null });
    await expect(readFile(join(root, ".hyperflow", "active-plan.md"), "utf8")).resolves.toContain("PLAN-0001");
  });

  it("rejects validation when a spec has no task coverage", async () => {
    const root = await projectWithSpec("tools-invalid");
    const repository = new ArtifactRepository(root);
    await repository.writePlan({
      frontmatter: { id: "PLAN-0001", title: "Broken", status: "draft", version: 1, related_specs: [], related_decisions: [], blocked_by: [], createdAt: now, updatedAt: now },
      body: ["# Broken", "", "## Architecture", "", "Minimal.", "", "## Dependencies", "", "- Node", "", "## Risk Register", "", "- Drift", "", "## Test Strategy", "", "Run tests.", "", "## Spec Coverage", ""].join("\n")
    });

    const validation = await hf_validate_plan({ targetDir: root, planId: "PLAN-0001" });

    expect(validation.ok).toBe(false);
    expect(validation.unmappedSpecs).toEqual(["SPEC-0001"]);
    expect(validation.errors.join("\n")).toContain("missing task coverage");
  });

  it("blocks planning while an unknown stack has unresolved blocking questions", async () => {
    const root = await projectWithSpec("tools-blocked", true);

    await expect(hf_write_plan({ targetDir: root })).rejects.toThrow(/blocking stack questions/i);
  });
});

async function projectWithSpec(name: string, blockingQuestion = false): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  await repository.writeState({
    ...createInitialState(name, now),
    phase: blockingQuestion ? "STACK_UNKNOWN" : "SPEC_CONFIRMED",
    project: { name, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: blockingQuestion ? "unknown" : "detected" },
    approvals: { specsApproved: !blockingQuestion, planApproved: false, dependenciesApproved: [], records: [] },
    artifactCounters: { spec: 1, question: blockingQuestion ? 1 : 0, decision: 0, plan: 0 }
  });
  const spec: SpecFrontmatter = { id: "SPEC-0001", title: "Create tasks", type: "feature", status: "confirmed", source: "prd.md#requirements", related_questions: blockingQuestion ? ["Q-0001"] : [], related_decisions: [], acceptance_criteria: ["Tasks are created."], edge_cases: [] };
  await repository.writeSpec({ frontmatter: spec, body: "# Create tasks\n" });
  if (blockingQuestion) {
    const question: QuestionFrontmatter = { id: "Q-0001", title: "Select project stack", status: "unresolved", blocks: ["SPEC-0001"], reason: "Stack unknown.", answer: null, resolved_by: null };
    await repository.writeQuestion({ frontmatter: question, body: "# Select project stack\n" });
  }
  return root;
}
