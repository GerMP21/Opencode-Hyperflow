import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

// The successor writes correctly but fails validation: the restore path must
// still put the predecessor approval back.
vi.mock("../../../src/tools/planning.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/tools/planning.js")>();
  return {
    ...actual,
    hf_validate_plan: async (options: { planId: string }) => ({
      ok: false,
      planId: options.planId,
      coverage: 0,
      unmappedSpecs: [],
      errors: ["forced invalid successor"],
      warnings: []
    })
  };
});

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState, type SpecFrontmatter } from "../../../src/core/schemas/index.js";
import { hf_write_plan } from "../../../src/tools/planning.js";
import { runReplanCommand } from "../../../src/workflows/commands/replan.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function approvedPlanProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  const repository = new ArtifactRepository(root);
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
  await repository.writeState({
    ...createInitialState(name, now),
    phase: "SPEC_CONFIRMED",
    project: { name, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: "detected" },
    approvals: { specsApproved: true, planApproved: false, dependenciesApproved: [], records: [] },
    artifactCounters: { spec: 1, question: 0, decision: 0, plan: 0 }
  });
  await repository.writeSpec({ frontmatter: spec, body: "# Create tasks\n" });
  const plan = await hf_write_plan({ targetDir: root });
  const stored = await repository.readPlan(plan.id);
  if (stored === null) throw new Error("missing plan");
  await repository.writePlan({ frontmatter: { ...stored.frontmatter, status: "active" }, body: stored.body });
  const state = await repository.readState();
  if (state === null) throw new Error("missing state");
  await repository.writeState({ ...state, phase: "PLAN_CONFIRMED", activePlanId: plan.id, approvals: { ...state.approvals, planApproved: true } });
  return root;
}

describe("re-plan invalid successor", () => {
  it("restores the predecessor approval and status when the successor fails validation", async () => {
    const root = await approvedPlanProject("replan-invalid-successor");
    const repository = new ArtifactRepository(root);

    const result = await runReplanCommand({ target: root, feedback: "Shift the storage layer.", approve: true });

    expect(result.ok).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toContain("PLAN_INVALID");
    const state = await repository.readState();
    expect(state?.approvals.planApproved).toBe(true);
    expect(state?.activePlanId).toBe("PLAN-0001");
    expect(state?.phase).toBe("PLAN_CONFIRMED");
    expect((await repository.readPlan("PLAN-0001"))?.frontmatter.status).toBe("active");
    expect((await repository.readPlan(result.plan?.id ?? "PLAN-0002"))?.frontmatter.status).toBe("draft");
  });
});
