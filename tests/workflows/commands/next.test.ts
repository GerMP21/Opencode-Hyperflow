import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState, type Task } from "../../../src/core/schemas/index.js";
import { runNextCommand } from "../../../src/workflows/commands/next.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runNextCommand", () => {
  it("selects a dependency-satisfied task instead of a higher-priority blocked task", async () => {
    const root = await project("ready");
    const repository = new ArtifactRepository(root);
    await repository.writeTasks({
      version: 1,
      tasks: [
        task("TASK-0001", "Start", "low", []),
        task("TASK-0002", "Blocked by start", "high", ["TASK-0001"])
      ],
      blocked: [],
      completed: []
    });

    const result = await runNextCommand({ target: root });

    expect(result.ok).toBe(true);
    expect(result.task?.id).toBe("TASK-0001");
    expect(result.reason).toContain("TASK-0001");
  });

  it("reports no ready task when the task graph is missing", async () => {
    const root = await project("missing");

    const result = await runNextCommand({ target: root });

    expect(result.ok).toBe(false);
    expect(result.task).toBeNull();
    expect(result.blockers[0]?.code).toBe("NO_READY_TASK");
  });
});

async function project(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-next-${name}-`));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  const base = createInitialState(name, now);
  await repository.writeState({ ...base, phase: "TASKS_READY", project: { ...base.project, root, stackStatus: "detected" } });
  return root;
}

function task(id: string, title: string, priority: Task["priority"], dependencies: string[]): Task {
  return {
    id,
    title,
    description: title,
    type: "implementation",
    priority,
    status: "pending",
    planId: "PLAN-0001",
    specIds: ["SPEC-0001"],
    decisionIds: [],
    dependencies,
    expectedTests: ["unit: feature"],
    risk: "low",
    parallelizable: true,
    acceptanceCriteria: ["Done."],
    filesLikelyTouched: ["src/feature.ts"],
    related_specs: ["SPEC-0001"],
    related_decisions: [],
    depends_on: dependencies,
    blocked_by: [],
    files: [],
    testRefs: []
  };
}
