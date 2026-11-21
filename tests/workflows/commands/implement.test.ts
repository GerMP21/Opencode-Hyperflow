import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState, type State, type Task } from "../../../src/core/schemas/index.js";
import { runImplementCommand } from "../../../src/workflows/commands/implement.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runImplementCommand", () => {
  it("refuses to implement when the targeted test already passes (red-first)", async () => {
    const root = await implementationProject("green", "process.exit(0)");

    const result = await runImplementCommand({ target: root, taskId: "TASK-0001" });

    expect(result.ok).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toContain("RED_TEST_REQUIRED");
    expect(result.message).toContain("already passes");
    // A refusal leaves the workflow where it was.
    expect(result.kernel.phaseAfter).toBe("TEST_STRATEGY_READY");
  });

  it("drives the task lifecycle from red to green and completes through the kernel", async () => {
    const root = await implementationProject("lifecycle", "process.exit(1)");

    const begun = await runImplementCommand({ target: root, taskId: "TASK-0001" });
    expect(begun.ok).toBe(true);
    expect(begun.red?.ok).toBe(false);
    expect(begun.kernel.phaseAfter).toBe("IMPLEMENTING");

    await writeFile(join(root, "package.json"), JSON.stringify({ name: "fixture", scripts: { test: "node -e \"process.exit(0)\"" } }), "utf8");
    const completed = await runImplementCommand({ target: root, taskId: "TASK-0001", action: "complete" });

    expect(completed.ok).toBe(true);
    expect(completed.kernel.phaseAfter).toBe("IMPLEMENTED");
    await expect(new ArtifactRepository(root).readTasks()).resolves.toMatchObject({ completed: ["TASK-0001"] });
  });
});

async function implementationProject(name: string, testScript: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-implement-${name}-`));
  roots.push(root);
  await mkdir(join(root, ".hyperflow", "specs"), { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify({ name, scripts: { test: `node -e "${testScript}"` } }), "utf8");

  const repository = new ArtifactRepository(root);
  const base = createInitialState(name, now);
  const state: State = {
    ...base,
    phase: "TEST_STRATEGY_READY",
    project: { ...base.project, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", stackStatus: "selected" },
    activePlanId: "PLAN-0001",
    approvals: { ...base.approvals, specsApproved: true, planApproved: true }
  };
  await repository.writeState(state);
  await repository.writeTestMap({ version: 1, language: "TypeScript", framework: "Vitest", packageManager: "npm", unit: "npm test", integration: null, bdd: null, property: null, fuzz: null, coverage: null, lint: null, typecheck: null, commands: {}, missingDependencies: [] });
  await repository.writeTasks({ version: 1, tasks: [task()], blocked: [], completed: [] });
  return root;
}

function task(): Task {
  return {
    id: "TASK-0001",
    title: "Implement the feature",
    description: "Implement the feature described by the spec.",
    type: "implementation",
    priority: "high",
    status: "pending",
    planId: "PLAN-0001",
    specIds: ["SPEC-0001"],
    decisionIds: [],
    dependencies: [],
    expectedTests: ["unit: feature"],
    risk: "low",
    parallelizable: true,
    acceptanceCriteria: ["The feature works."],
    filesLikelyTouched: ["tests/feature.test.ts"],
    related_specs: ["SPEC-0001"],
    related_decisions: [],
    depends_on: [],
    blocked_by: [],
    files: [],
    testRefs: ["tests/feature.test.ts"]
  };
}
