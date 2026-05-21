import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository, atomicWriteJson } from "../../src/core/artifacts/index.js";
import { createInitialState, CURRENT_SCHEMA_VERSION } from "../../src/core/schemas/index.js";
import { hf_detect_behavior_drift, hf_detect_spec_drift, hf_score_quality } from "../../src/tools/index.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("drift and quality tools", () => {
  it("reports implementation files not mapped to specs", async () => {
    const root = await qualityProject("drift-unmapped");

    const result = await hf_detect_spec_drift({ targetDir: root });

    expect(result.ok).toBe(false);
    expect(result.report.unmappedImplementation.map((item) => item.path)).toContain("src/unmapped.ts");
  });

  it("requires zero unapproved behavior changes for refactors", async () => {
    const root = await qualityProject("behavior-drift");

    const result = await hf_detect_behavior_drift({ targetDir: root, changedFiles: ["src/auth.ts"] });

    expect(result.ok).toBe(false);
    expect(result.report.unapprovedChanges[0]?.reason).toContain("no accepted refactor-behavior-change approval");
  });

  it("scores quality with category evidence links", async () => {
    const root = await qualityProject("quality-score");
    await atomicWriteJson(join(root, ".hyperflow", "fuzz", "latest.json"), { status: "passed" });
    await atomicWriteJson(join(root, ".hyperflow", "ablation", "latest.json"), { status: "sensitive" });

    const result = await hf_score_quality({ targetDir: root });

    expect(result.score.categories.every((category) => category.evidence.length > 0)).toBe(true);
    expect(result.score.categories.find((category) => category.id === "ablation-sensitivity")?.rationale).toContain("Ablation status");
    expect(result.score.overall).toBeGreaterThanOrEqual(0);
  });
});

async function qualityProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  await mkdir(join(root, ".hyperflow", "specs"), { recursive: true });
  await mkdir(join(root, ".hyperflow", "fuzz"), { recursive: true });
  await mkdir(join(root, ".hyperflow", "ablation"), { recursive: true });
  await mkdir(join(root, "src"), { recursive: true });
  const repository = new ArtifactRepository(root);
  await repository.writeState({ ...createInitialState(name, "2026-01-01T00:00:00.000Z"), phase: "VERIFIED", project: { name, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: "detected" } });
  await repository.writeSpec({ frontmatter: { id: "SPEC-0001", title: "Mapped behavior", type: "feature", status: "confirmed", source: "test", related_questions: [], related_decisions: [], acceptance_criteria: ["Mapped behavior works."], edge_cases: [] }, body: "# Mapped behavior\n" });
  await repository.writeTasks({ version: CURRENT_SCHEMA_VERSION, blocked: [], completed: [], tasks: [{ id: "TASK-0001", title: "Mapped task", description: "Map one source file.", type: "implementation", priority: "medium", status: "completed", planId: "PLAN-0001", specIds: ["SPEC-0001"], decisionIds: [], dependencies: [], expectedTests: ["unit"], risk: "low", parallelizable: true, acceptanceCriteria: ["Mapped behavior works."], filesLikelyTouched: ["src/mapped.ts"], related_specs: ["SPEC-0001"], related_decisions: [], depends_on: [], blocked_by: [], files: ["src/mapped.ts"], testRefs: ["unit"] }] });
  await atomicWriteJson(join(root, ".hyperflow", "quality-report.json"), { version: CURRENT_SCHEMA_VERSION, overall: "passed", gates: [{ id: "unit", name: "Unit tests", status: "passed", command: "npm test", required: true, lastRunAt: "2026-01-01T00:00:00.000Z", details: "Evidence: .hyperflow/verification/unit.log" }, { id: "lint", name: "Lint", status: "passed", command: "npm run lint", required: true, lastRunAt: "2026-01-01T00:00:00.000Z", details: "Evidence: .hyperflow/verification/lint.log" }, { id: "typecheck", name: "Type check", status: "passed", command: "npm run typecheck", required: true, lastRunAt: "2026-01-01T00:00:00.000Z", details: "Evidence: .hyperflow/verification/typecheck.log" }], failures: [], warnings: [], recommendations: ["ok"], logs: {}, generatedAt: "2026-01-01T00:00:00.000Z" });
  await atomicWriteJson(join(root, "src", "mapped.ts"), { mapped: true });
  await atomicWriteJson(join(root, "src", "unmapped.ts"), { unmapped: true });
  return root;
}
