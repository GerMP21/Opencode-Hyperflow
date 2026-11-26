import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

// Fail only the activation transition (the third request), after the reject and
// the draft transition have succeeded.
vi.mock("../../../src/core/workflow/command-transition.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/core/workflow/command-transition.js")>();
  let calls = 0;
  return {
    ...actual,
    requestPhaseTransition: async (...args: Parameters<typeof actual.requestPhaseTransition>) => {
      calls += 1;
      if (calls === 3) {
        return {
          ok: false,
          command: "forced",
          phaseBefore: "PLAN_DRAFTED" as const,
          phaseAfter: "PLAN_DRAFTED" as const,
          state: null,
          blockers: [{ code: "FORCED_ACTIVATION", message: "forced activation failure" }]
        };
      }
      return actual.requestPhaseTransition(...args);
    }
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

describe("re-plan activation failure", () => {
  it("resets the successor to draft and restores the predecessor", async () => {
    const root = await approvedPlanProject("replan-activation-failure");
    const repository = new ArtifactRepository(root);

    const result = await runReplanCommand({ target: root, feedback: "Shift the storage layer.", approve: true });

    expect(result.ok).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toContain("FORCED_ACTIVATION");
    const state = await repository.readState();
    expect(state?.phase).toBe("PLAN_CONFIRMED");
    expect(state?.approvals.planApproved).toBe(true);
    expect(state?.activePlanId).toBe("PLAN-0001");
    expect((await repository.readPlan("PLAN-0001"))?.frontmatter.status).toBe("active");
    expect((await repository.readPlan(result.plan?.id ?? "PLAN-0002"))?.frontmatter.status).toBe("draft");
  });
});
