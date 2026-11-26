import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState, type WorkflowPhase } from "../../src/core/schemas/index.js";
import { hf_write_atomic_decision } from "../../src/tools/prd.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function project(phase: WorkflowPhase, approved: boolean): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-decision-approval-"));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  const base = createInitialState("decision-approval", now);
  await repository.writeState({
    ...base,
    phase,
    activePlanId: "PLAN-0001",
    approvals: { ...base.approvals, specsApproved: approved, planApproved: approved }
  });
  return root;
}

describe("decision approval invalidation", () => {
  it("clears the plan approval and leaves the spec approval and active plan alone", async () => {
    const root = await project("PLAN_CONFIRMED", true);

    await hf_write_atomic_decision({ targetDir: root, title: "Storage engine", decision: "Switch the storage engine." });

    const state = await new ArtifactRepository(root).readState();
    expect(state?.approvals.planApproved).toBe(false);
    expect(state?.approvals.specsApproved).toBe(true);
    expect(state?.activePlanId).toBe("PLAN-0001");
  });

  it("does not invent an approval when none was recorded", async () => {
    const root = await project("SPEC_CONFIRMED", false);

    await hf_write_atomic_decision({ targetDir: root, title: "Storage engine", decision: "Switch the storage engine." });

    const state = await new ArtifactRepository(root).readState();
    expect(state?.approvals.planApproved).toBe(false);
    expect(state?.approvals.specsApproved).toBe(false);
  });

  it("writes the decision when no state file exists and creates no state", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-decision-no-state-"));
    roots.push(root);
    await stat(join(root, ".hyperflow", "state.json")).then(() => { throw new Error("state should not exist"); }).catch((error: unknown) => {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    });

    const result = await hf_write_atomic_decision({ targetDir: root, title: "Storage engine", decision: "Switch the storage engine." });

    expect(result.id).toBe("DEC-0001");
    await expect(readFile(result.path, "utf8")).resolves.toContain("Switch the storage engine");
    await expect(stat(join(root, ".hyperflow", "state.json"))).rejects.toThrow();
  });
});
