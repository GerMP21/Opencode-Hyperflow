import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState } from "../../src/core/schemas/index.js";
import { runInitCommand } from "../../src/workflows/commands/init.js";
import { runStatusCommand } from "../../src/workflows/commands/status.js";

const tempRoots: string[] = [];

async function tempProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-workflow-status-${name}-`));
  tempRoots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runStatusCommand", () => {
  it("reports uninitialized repositories without writing state", async () => {
    const root = await tempProject("uninitialized");

    const result = await runStatusCommand({ target: root });

    expect(result.ok).toBe(false);
    expect(result.phase).toBe("UNINITIALIZED");
    expect(result.nextAction).toBe("Run hf-init.");
  });

  it("derives phase, blockers, gates, recent decisions, current task, and next action from artifacts", async () => {
    const root = await tempProject("initialized");
    await runInitCommand({ target: root, json: true });
    const repository = new ArtifactRepository(root);
    const state = await repository.readState();
    if (state === null) throw new Error("missing state");
    await repository.writeState({ ...state, activePlanId: "PLAN-0001", currentTaskId: "TASK-0001" });
    await repository.writePlan({ frontmatter: { id: "PLAN-0001", title: "Plan", status: "active", version: 1, related_specs: [], related_decisions: [], blocked_by: [], createdAt: state.createdAt, updatedAt: state.updatedAt }, body: "# Plan\n" });
    await repository.writeDecision({ frontmatter: { id: "DEC-0001", title: "Use Vitest", status: "accepted", context: null, decision: "Use Vitest", consequences: ["Fast tests"], related_specs: [], resolved_questions: [], supersedes: [] }, body: "# Use Vitest\n" });
    await repository.writeTasks({ version: 1, tasks: [{ id: "TASK-0001", title: "Build command", description: "Build the command for status testing.", type: "implementation", priority: "high", status: "blocked", planId: "PLAN-0001", specIds: [], decisionIds: [], dependencies: [], expectedTests: [], risk: "medium", parallelizable: false, acceptanceCriteria: ["Command is built."], filesLikelyTouched: ["src/workflows/commands/status.ts"], related_specs: [], related_decisions: [], depends_on: [], blocked_by: ["Q-0001"], files: [], testRefs: [] }], blocked: ["TASK-0001"], completed: [] });

    const result = await runStatusCommand({ target: root });

    expect(result.ok).toBe(true);
    expect(result.phase).toBe("STACK_UNKNOWN");
    expect(result.activePlan?.id).toBe("PLAN-0001");
    expect(result.currentTask?.id).toBe("TASK-0001");
    expect(result.blockers).toEqual(expect.arrayContaining([expect.stringContaining("TASK-0001"), expect.stringContaining("Q-0001")]));
    expect(result.recentDecisions[0]?.id).toBe("DEC-0001");
    expect(result.gates.map((gate) => gate.id)).toContain("unitTestsPass");
    // HyperConductor now returns next command instead of message
    expect(result.nextAction).toBe("hf-clarify");
  });

  it("reports initialized state created outside init", async () => {
    const root = await tempProject("manual");
    const repository = new ArtifactRepository(root);
    await repository.writeState({ ...createInitialState("manual"), project: { ...createInitialState("manual").project, root } });

    const result = await runStatusCommand({ target: root });

    expect(result.ok).toBe(true);
    expect(result.phase).toBe("INITIALIZED");
  });
});
