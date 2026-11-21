import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { workflowPhases, type WorkflowPhase } from "../../src/core/schemas/index.js";
import { WorkflowKernel } from "../../src/core/workflow/index.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("complete phase model", () => {
  it("assigns all twenty-one phases through the kernel", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-phases-"));
    roots.push(root);
    const repository = new ArtifactRepository(root);
    const kernel = new WorkflowKernel(root, { repository });
    const reached = new Set<WorkflowPhase>();

    const bootstrapped = await kernel.bootstrap("phases", "EMPTY");
    expect(bootstrapped.ok).toBe(true);
    reached.add(bootstrapped.phaseAfter);

    const order: WorkflowPhase[] = [
      "INITIALIZED",
      "STACK_UNKNOWN",
      "STACK_SELECTED",
      "PRD_CAPTURED",
      "PRD_ATOMIZED",
      "SPEC_DRAFTED",
      "SPEC_BLOCKED",
      "SPEC_CONFIRMED",
      "PLAN_DRAFTED",
      "PLAN_REJECTED",
      "PLAN_CONFIRMED",
      "TASKS_READY",
      "TEST_STRATEGY_READY"
    ];

    for (const targetPhase of order) {
      const result = await kernel.execute({ command: `phase.${targetPhase}`, targetPhase, operations: ["read"] });
      expect(result.ok, targetPhase).toBe(true);
      reached.add(result.phaseAfter);
    }

    const state = await repository.readState();
    if (state === null) throw new Error("missing state");
    await repository.writeState({ ...state, project: { ...state.project, stackStatus: "selected" }, approvals: { ...state.approvals, specsApproved: true, planApproved: true } });

    const implementation = await kernel.execute({ command: "phase.IMPLEMENTING", targetPhase: "IMPLEMENTING", operations: ["edit-app-code"], taskId: "TASK-0001" });
    expect(implementation.ok).toBe(true);
    reached.add(implementation.phaseAfter);

    for (const targetPhase of ["IMPLEMENTED", "VERIFYING", "VERIFIED", "SHIP_READY", "HANDOFF_READY", "BLOCKED"] as WorkflowPhase[]) {
      const result = await kernel.execute({ command: `phase.${targetPhase}`, targetPhase, operations: ["read"] });
      expect(result.ok, targetPhase).toBe(true);
      reached.add(result.phaseAfter);
    }

    expect(workflowPhases).toHaveLength(21);
    expect([...reached].sort()).toEqual([...workflowPhases].sort());
  });
});
