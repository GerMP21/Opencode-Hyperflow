import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState, type State, type Task } from "../../src/core/schemas/index.js";
import { REPAIR_ATTEMPT_LIMIT } from "../../src/tools/implementation.js";
import { hf_begin_task, hf_complete_task, hf_record_attempt } from "../../src/tools/lifecycle.js";

/**
 * The three task-lifecycle tools (task 1.8). The project's test script is a
 * small file whose exit code the test controls and which logs every run, so a
 * test can prove not only what a tool returned but whether it ran anything.
 */

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function project(exitCode: number): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-lifecycle-"));
  roots.push(root);
  await mkdir(join(root, ".hyperflow", "specs"), { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "lifecycle", scripts: { test: "node check.cjs" } }), "utf8");
  await setExit(root, exitCode);

  const repository = new ArtifactRepository(root);
  const base = createInitialState("lifecycle", now);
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

async function setExit(root: string, exitCode: number): Promise<void> {
  await writeFile(
    join(root, "check.cjs"),
    `require("node:fs").appendFileSync(__dirname + "/runs.log", "run\\n");\nprocess.exit(${String(exitCode)});\n`,
    "utf8"
  );
}

async function runCount(root: string): Promise<number> {
  try {
    return (await readFile(join(root, "runs.log"), "utf8")).split("\n").filter(Boolean).length;
  } catch {
    return 0;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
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
    parallelizable: false,
    acceptanceCriteria: ["The feature works."],
    filesLikelyTouched: ["src/feature.ts"],
    related_specs: [],
    related_decisions: [],
    depends_on: [],
    blocked_by: [],
    files: [],
    testRefs: []
  };
}

const evidence = (root: string): string => join(root, ".hyperflow", "verification", "TASK-0001-implementation.json");

describe("hf_begin_task", () => {
  it("refuses to start when the targeted test already passes, and changes nothing", async () => {
    const root = await project(0);
    const repository = new ArtifactRepository(root);
    const stateBefore = await readFile(join(root, ".hyperflow", "state.json"), "utf8");

    const result = await hf_begin_task({ targetDir: root, taskId: "TASK-0001" });

    expect(result.ok).toBe(false);
    expect(result.message).toContain("already passes");
    expect(result.red?.ok).toBe(true);
    expect(await readFile(join(root, ".hyperflow", "state.json"), "utf8")).toBe(stateBefore);
    expect((await repository.readTasks())?.tasks[0]?.status).toBe("pending");
    expect(await exists(evidence(root))).toBe(false);
  });

  it("starts from a failing test and records it as the red evidence", async () => {
    const root = await project(1);

    const result = await hf_begin_task({ targetDir: root, taskId: "TASK-0001" });

    expect(result).toMatchObject({ ok: true, task: { status: "in_progress" }, red: { ok: false } });
    expect((await new ArtifactRepository(root).readState())?.phase).toBe("IMPLEMENTING");
    expect(JSON.parse(await readFile(evidence(root), "utf8"))).toMatchObject({ taskId: "TASK-0001", red: { ok: false }, attempts: [] });
  });
});

describe("hf_record_attempt", () => {
  it("blocks the task when the repair budget is spent and refuses further attempts without running them", async () => {
    const root = await project(1);
    await hf_begin_task({ targetDir: root, taskId: "TASK-0001" });

    const results = [];
    for (let attempt = 1; attempt <= REPAIR_ATTEMPT_LIMIT; attempt += 1) {
      results.push(await hf_record_attempt({ targetDir: root, taskId: "TASK-0001", summary: `try ${String(attempt)}` }));
    }
    expect(results.map((result) => result.remainingAttempts)).toEqual([2, 1, 0]);
    expect(results.at(-1)).toMatchObject({ ok: false, blocked: true, task: { status: "blocked" } });
    expect((await new ArtifactRepository(root).readTasks())?.blocked).toEqual(["TASK-0001"]);

    const runsBefore = await runCount(root);
    const beyond = await hf_record_attempt({ targetDir: root, taskId: "TASK-0001" });

    expect(beyond).toMatchObject({ ok: false, blocked: true, attempt: REPAIR_ATTEMPT_LIMIT, remainingAttempts: 0 });
    expect(beyond.message).toContain("no further attempt was run");
    expect(await runCount(root)).toBe(runsBefore);
    expect(JSON.parse(await readFile(evidence(root), "utf8")).attempts).toHaveLength(REPAIR_ATTEMPT_LIMIT);
  }, 20_000);

  it("reports a green attempt without blocking", async () => {
    const root = await project(1);
    await hf_begin_task({ targetDir: root, taskId: "TASK-0001" });
    await setExit(root, 0);

    const result = await hf_record_attempt({ targetDir: root, taskId: "TASK-0001", changedFiles: ["src/feature.ts"] });

    expect(result).toMatchObject({ ok: true, blocked: false, attempt: 1, remainingAttempts: REPAIR_ATTEMPT_LIMIT - 1 });
  });
});

describe("hf_complete_task", () => {
  it("completes a green task through the kernel and writes evidence", async () => {
    const root = await project(1);
    await hf_begin_task({ targetDir: root, taskId: "TASK-0001" });
    await setExit(root, 0);
    await hf_record_attempt({ targetDir: root, taskId: "TASK-0001", changedFiles: ["src/feature.ts"] });

    const result = await hf_complete_task({ targetDir: root, taskId: "TASK-0001" });

    expect(result).toMatchObject({ ok: true, task: { status: "passed" }, evidencePath: evidence(root) });
    const repository = new ArtifactRepository(root);
    expect((await repository.readState())?.phase).toBe("IMPLEMENTED");
    expect((await repository.readTasks())?.completed).toEqual(["TASK-0001"]);
    expect((await repository.readTasks())?.tasks[0]?.files).toEqual(["src/feature.ts"]);
    expect(JSON.parse(await readFile(evidence(root), "utf8"))).toMatchObject({ changedFiles: ["src/feature.ts"] });
  }, 20_000);

  it("refuses to complete while the targeted test still fails", async () => {
    const root = await project(1);
    await hf_begin_task({ targetDir: root, taskId: "TASK-0001" });

    const result = await hf_complete_task({ targetDir: root, taskId: "TASK-0001" });

    expect(result).toMatchObject({ ok: false, blocked: true });
    expect(result.message).toContain("still failing");
  });
});
