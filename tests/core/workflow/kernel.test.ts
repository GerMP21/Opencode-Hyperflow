import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState, type State } from "../../../src/core/schemas/index.js";
import { WorkflowKernel } from "../../../src/core/workflow/index.js";

const now = "2026-01-01T00:00:00.000Z";
const tempRoots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-kernel-"));
  tempRoots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("workflow-kernel", () => {
  it("executes deterministic workflow updates, writes state, and appends local audit details", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    await repository.writeState(createInitialState("example", now));

    const kernel = new WorkflowKernel(root, { repository });
    const result = await kernel.execute(
      {
        command: "init",
        targetPhase: "STACK_SELECTED",
        operations: ["read", "edit-hyperflow"],
        artifactsChanged: [{ path: ".hyperflow/state.json", action: "updated" }]
      },
      (state) => ({
        state: {
          ...state,
          project: {
            ...state.project,
            languages: ["TypeScript"],
            stackStatus: "selected"
          }
        }
      })
    );

    expect(result.ok).toBe(true);
    expect(result.phaseBefore).toBe("INITIALIZED");
    expect(result.phaseAfter).toBe("STACK_SELECTED");
    await expect(repository.readState()).resolves.toMatchObject({ phase: "STACK_SELECTED", project: { stackStatus: "selected" } });

    const auditLog = await readFile(join(root, ".hyperflow", "audit.log"), "utf8");
    const audit = JSON.parse(auditLog.trim()) as { event: string; details: Record<string, unknown> };
    expect(audit.event).toBe("workflow.command.completed");
    expect(audit.details).toMatchObject({ command: "init", phaseBefore: "INITIALIZED", phaseAfter: "STACK_SELECTED", telemetry: "local-only" });
  });

  it("rejects illegal transitions before mutating state", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    await repository.writeState({ ...implementationReadyState(root), phase: "IMPLEMENTING", currentTaskId: "TASK-0001" });

    const kernel = new WorkflowKernel(root, { repository });
    await expect(kernel.execute({ command: "hf-ship", targetPhase: "SHIP_READY", operations: ["read"] })).rejects.toThrow(
      "Illegal phase transition: IMPLEMENTING -> SHIP_READY"
    );
    await expect(repository.readState()).resolves.toMatchObject({ phase: "IMPLEMENTING" });
  });

  it("blocks implementation when stack, approvals, task, and phase preconditions are missing", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    await repository.writeState({ ...createInitialState("example", now), phase: "STACK_UNKNOWN" });

    const kernel = new WorkflowKernel(root, { repository });
    const result = await kernel.execute({ command: "hf-implement", targetPhase: "IMPLEMENTING", operations: ["read", "edit-app-code"], taskId: "TASK-0001" });

    expect(result.ok).toBe(false);
    expect(result.phaseAfter).toBe("STACK_UNKNOWN");
    expect(result.blockers.map((blocker) => blocker.code)).toEqual(expect.arrayContaining(["STACK_SELECTION_REQUIRED", "SPECS_APPROVAL_REQUIRED", "PLAN_APPROVAL_REQUIRED"]));
    const auditLog = await readFile(join(root, ".hyperflow", "audit.log"), "utf8");
    expect(auditLog).toContain("workflow.command.blocked");
  });

  it("enforces approval-required checkpoint operations", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    await repository.writeState(implementationReadyState(root));

    const kernel = new WorkflowKernel(root, { repository });
    const blocked = await kernel.execute({ command: "hf-implement", targetPhase: "IMPLEMENTING", operations: ["read", "dependency-install"], taskId: "TASK-0001" });

    expect(blocked.ok).toBe(false);
    expect(blocked.blockers).toContainEqual(expect.objectContaining({ code: "APPROVAL_REQUIRED" }));
  });

  it("allows approved implementation to set current task through the kernel", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    await repository.writeState(implementationReadyState(root));

    const kernel = new WorkflowKernel(root, { repository });
    const result = await kernel.execute({ command: "hf-implement", targetPhase: "IMPLEMENTING", operations: ["read", "edit-app-code"], taskId: "TASK-0001" });

    expect(result.ok).toBe(true);
    expect(result.state).toMatchObject({ phase: "IMPLEMENTING", currentTaskId: "TASK-0001" });
  });
});

function implementationReadyState(root: string): State {
  const state = createInitialState("example", now);
  return {
    ...state,
    phase: "TEST_STRATEGY_READY",
    project: {
      ...state.project,
      root,
      stackStatus: "selected"
    },
    activePlanId: "PLAN-0001",
    approvals: {
      ...state.approvals,
      specsApproved: true,
      planApproved: true
    }
  };
}
