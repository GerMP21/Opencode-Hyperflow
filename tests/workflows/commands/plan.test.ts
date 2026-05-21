import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState, type SpecFrontmatter } from "../../../src/core/schemas/index.js";
import { runPlanCommand } from "../../../src/workflows/commands/plan.js";
import { runReplanCommand } from "../../../src/workflows/commands/replan.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("planning commands", () => {
  it("creates and approves a PLAN artifact with spec mappings", async () => {
    const root = await confirmedProject("plan");

    const result = await runPlanCommand({ target: root, approve: true });

    expect(result.ok).toBe(true);
    expect(result.plan.id).toBe("PLAN-0001");
    expect(result.activation?.planId).toBe("PLAN-0001");
    expect(result.kernel.state.activePlanId).toBe("PLAN-0001");
    const plan = await readFile(join(root, ".hyperflow", "plans", "PLAN-0001.md"), "utf8");
    expect(plan).toContain('related_specs: ["SPEC-0001"]');
    expect(plan).toContain("## Risk Register");
    await expect(readFile(join(root, ".hyperflow", "active-plan.md"), "utf8")).resolves.toContain("PLAN-0001");
  });

  it("creates a new plan version for replan feedback and preserves the old plan", async () => {
    const root = await confirmedProject("replan");
    await runPlanCommand({ target: root, approve: true });

    const result = await runReplanCommand({ target: root, feedback: "Prefer PostgreSQL and Redis.", approve: true });

    expect(result.previousPlanId).toBe("PLAN-0001");
    expect(result.plan.id).toBe("PLAN-0002");
    expect(result.feedbackDecision.id).toBe("DEC-0001");
    await expect(readFile(join(root, ".hyperflow", "plans", "PLAN-0001.md"), "utf8")).resolves.toContain("PLAN-0001");
    await expect(readFile(join(root, ".hyperflow", "plans", "PLAN-0002.md"), "utf8")).resolves.toContain("Prefer PostgreSQL and Redis.");
    await expect(readFile(join(root, ".hyperflow", "active-plan.md"), "utf8")).resolves.toContain("PLAN-0002");
  });
});

async function confirmedProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  await repository.writeState({
    ...createInitialState(name, now),
    phase: "SPEC_CONFIRMED",
    project: { name, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: "detected" },
    approvals: { specsApproved: true, planApproved: false, dependenciesApproved: [], records: [] },
    artifactCounters: { spec: 1, question: 0, decision: 0, plan: 0 }
  });
  const spec: SpecFrontmatter = { id: "SPEC-0001", title: "Create tasks", type: "feature", status: "confirmed", source: "prd.md#requirements", related_questions: [], related_decisions: [], acceptance_criteria: ["Tasks are created."], edge_cases: [] };
  await repository.writeSpec({ frontmatter: spec, body: "# Create tasks\n" });
  return root;
}
