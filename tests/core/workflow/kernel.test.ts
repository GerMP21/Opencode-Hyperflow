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

  it.each([
    ["SHIP_READY", "TEST_STRATEGY_READY"],
    ["SHIP_READY", "IMPLEMENTED"],
    ["SHIP_READY", "INITIALIZED"],
    ["VERIFIED", "TEST_STRATEGY_READY"],
    ["VERIFIED", "INITIALIZED"]
  ] as const)("refuses to enter %s from %s and names the legal entry", async (target, from) => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    await repository.writeState({ ...createInitialState("entry", now), phase: from });
    const before = await readFile(join(root, ".hyperflow", "state.json"), "utf8");

    const result = await new WorkflowKernel(root, { repository }).execute({ command: "entry", targetPhase: target, operations: ["read"] });

    expect(result.ok).toBe(false);
    expect(result.blockers[0]).toMatchObject({ code: "PHASE_PRECONDITION_FAILED" });
    expect(result.blockers[0]?.message).toContain(`${target} can only be reached from`);
    expect(await readFile(join(root, ".hyperflow", "state.json"), "utf8")).toBe(before);
  });

  it.each([
    ["VERIFIED", "IMPLEMENTED"],
    ["VERIFIED", "VERIFYING"],
    ["SHIP_READY", "VERIFIED"]
  ] as const)("permits entering %s from %s", async (target, from) => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    await repository.writeState({ ...createInitialState("entry", now), phase: from });

    const result = await new WorkflowKernel(root, { repository }).execute({ command: "entry", targetPhase: target, operations: ["read"] });

    expect(result).toMatchObject({ ok: true, phaseAfter: target });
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

  describe("check", () => {
    it("reports an illegal transition as a blocker without throwing or writing", async () => {
      const root = await tempRoot();
      const repository = new ArtifactRepository(root);
      await repository.writeState({ ...implementationReadyState(root), phase: "IMPLEMENTING", currentTaskId: "TASK-0001" });

      const kernel = new WorkflowKernel(root, { repository });
      const result = await kernel.check({ command: "hf-ship", targetPhase: "SHIP_READY", operations: ["read"] });

      expect(result.ok).toBe(false);
      expect(result.phaseBefore).toBe("IMPLEMENTING");
      expect(result.phaseAfter).toBe("IMPLEMENTING");
      expect(result.blockers.map((blocker) => blocker.code)).toEqual(["ILLEGAL_PHASE_TRANSITION"]);
      await expect(repository.readState()).resolves.toMatchObject({ phase: "IMPLEMENTING" });
      const auditLog = await readFile(join(root, ".hyperflow", "audit.log"), "utf8").catch(() => "");
      expect(auditLog).toBe("");
    });

    it("reports the same missing-approval blockers as execute", async () => {
      const root = await tempRoot();
      const repository = new ArtifactRepository(root);
      await repository.writeState({ ...createInitialState("example", now), phase: "TEST_STRATEGY_READY", project: { ...createInitialState("example", now).project, stackStatus: "detected" } });

      const kernel = new WorkflowKernel(root, { repository });
      const request = { command: "hf-implement", targetPhase: "IMPLEMENTING" as const, operations: ["edit-app-code"], taskId: "TASK-0001" };
      const checked = await kernel.check(request);
      const executed = await kernel.execute(request);

      expect(checked.ok).toBe(false);
      expect(checked.blockers.map((blocker) => blocker.code)).toEqual(executed.blockers.map((blocker) => blocker.code));
      expect(checked.blockers.map((blocker) => blocker.code)).toEqual(expect.arrayContaining(["SPECS_APPROVAL_REQUIRED", "PLAN_APPROVAL_REQUIRED"]));
    });

    it("reports a satisfied request as ok with the target phase", async () => {
      const root = await tempRoot();
      const repository = new ArtifactRepository(root);
      await repository.writeState(implementationReadyState(root));

      const kernel = new WorkflowKernel(root, { repository });
      const result = await kernel.check({ command: "hf-implement", targetPhase: "IMPLEMENTING", operations: ["edit-app-code"], taskId: "TASK-0001" });

      expect(result.ok).toBe(true);
      expect(result.phaseBefore).toBe("TEST_STRATEGY_READY");
      expect(result.phaseAfter).toBe("IMPLEMENTING");
      expect(result.blockers).toEqual([]);
      await expect(repository.readState()).resolves.toMatchObject({ phase: "TEST_STRATEGY_READY" });
    });

    it("reports STATE_MISSING as a blocker when the project is not initialized", async () => {
      const root = await tempRoot();
      const repository = new ArtifactRepository(root);

      const kernel = new WorkflowKernel(root, { repository });
      const result = await kernel.check({ command: "hf-init", targetPhase: "STACK_SELECTED", operations: ["edit-hyperflow"] });

      expect(result.ok).toBe(false);
      expect(result.blockers.map((blocker) => blocker.code)).toEqual(["STATE_MISSING"]);
      await expect(repository.readState()).resolves.toBeNull();
    });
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
