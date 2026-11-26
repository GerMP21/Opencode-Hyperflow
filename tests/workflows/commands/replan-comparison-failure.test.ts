import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

// Force the comparison to fail after the reject transition, which is the point
// where the predecessor approval used to be lost.
vi.mock("../../../src/tools/comparison.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/tools/comparison.js")>();
  return {
    ...actual,
    writePlanComparison: async () => {
      throw new Error("forced comparison failure");
    }
  };
});

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState, type SpecFrontmatter } from "../../../src/core/schemas/index.js";
import { runPlanCommand } from "../../../src/workflows/commands/plan.js";
import { runReplanCommand } from "../../../src/workflows/commands/replan.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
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
  const spec: SpecFrontmatter = {
    id: "SPEC-0001",
    title: "Create tasks",
    type: "feature",
    status: "confirmed",
    source: null,
    related_questions: [],
    related_decisions: [],
    acceptance_criteria: ["Tasks are created."],
    edge_cases: []
  };
  await repository.writeSpec({ frontmatter: spec, body: "# Create tasks\n" });
  return root;
}

describe("re-plan failure atomicity", () => {
  it("restores the predecessor approval and status when the comparison fails", async () => {
    const root = await confirmedProject("replan-comparison-failure");
    const repository = new ArtifactRepository(root);
    await runPlanCommand({ target: root, approve: true });

    const result = await runReplanCommand({ target: root, feedback: "Shift the storage layer.", approve: false });

    expect(result.ok).toBe(false);
    expect(result.blockers[0]?.code).toBe("COMPARISON_FAILED");
    const state = await repository.readState();
    expect(state?.approvals.planApproved).toBe(true);
    expect(state?.activePlanId).toBe("PLAN-0001");
    expect(state?.phase).toBe("PLAN_CONFIRMED");
    expect((await repository.readPlan("PLAN-0001"))?.frontmatter.status).toBe("active");
    expect((await repository.readPlan(result.plan?.id ?? "PLAN-0002"))?.frontmatter.status).toBe("draft");
    expect(result.feedbackDecision).not.toBeNull();
    await expect(readFile(result.feedbackDecision?.path ?? "", "utf8")).resolves.toContain("Shift the storage layer");
  });
});
