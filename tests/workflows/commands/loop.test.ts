import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState, type State, type Task } from "../../../src/core/schemas/index.js";
import { runLoopCommand } from "../../../src/workflows/commands/loop.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runLoopCommand", () => {
  it("stops at a checkpoint when a required approval is missing", async () => {
    const root = await project("checkpoint", { approvals: false });

    const result = await runLoopCommand({ target: root });

    expect(result.stopped).toBe(true);
    expect(result.stopReason).toBe("checkpoint");
    expect(result.blockers.map((blocker) => blocker.code)).toEqual(expect.arrayContaining(["SPECS_APPROVAL_REQUIRED", "PLAN_APPROVAL_REQUIRED"]));
    await expect(new ArtifactRepository(root).readState()).resolves.toMatchObject({ phase: "TEST_STRATEGY_READY" });
  });

  it("stops at the repair limit and reports the failing task", async () => {
    const root = await project("repair", { approvals: true });
    await mkdir(join(root, ".hyperflow", "verification"), { recursive: true });
    await writeFile(
      join(root, ".hyperflow", "verification", "TASK-0001-implementation.json"),
      JSON.stringify({ taskId: "TASK-0001", attempts: [{}, {}, {}] }),
      "utf8"
    );

    const result = await runLoopCommand({ target: root });

    expect(result.stopReason).toBe("repair-limit");
    expect(result.task?.id).toBe("TASK-0001");
    expect(result.blockers[0]?.code).toBe("REPAIR_LIMIT_REACHED");
  });

  it("stops at a blocker instead of skipping a blocked task", async () => {
    const root = await project("blocked", { approvals: true, blocked: true });

    const result = await runLoopCommand({ target: root });

    expect(result.stopReason).toBe("blocker");
    expect(result.blockers[0]?.code).toBe("TASK_BLOCKED");
  });

  it("stops at a blocked task even when other tasks are ready, and starts none of them", async () => {
    const root = await projectWith("blocked-with-ready", [
      task({ id: "TASK-0001", status: "blocked" }),
      task({ id: "TASK-0002", filesLikelyTouched: ["tests/two.test.ts"] }),
      task({ id: "TASK-0003", filesLikelyTouched: ["tests/three.test.ts"] })
    ]);
    const stateBefore = await readFile(join(root, ".hyperflow", "state.json"), "utf8");

    const result = await runLoopCommand({ target: root });

    expect(result.stopReason).toBe("blocker");
    expect(result.task?.id).toBe("TASK-0001");
    expect(result.blockers.map((blocker) => blocker.message).join()).toContain("TASK-0001 is blocked");
    expect(result.remainingReady).toEqual(expect.arrayContaining(["TASK-0002", "TASK-0003"]));
    expect(result.iterations).toEqual([]);
    expect(result.nextAction).toContain("TASK-0001");
    expect(await readFile(join(root, ".hyperflow", "state.json"), "utf8")).toBe(stateBefore);
    const tasks = await new ArtifactRepository(root).readTasks();
    expect(tasks?.tasks.map((candidate) => candidate.status)).toEqual(["blocked", "pending", "pending"]);
  });

  it("stops at a failed task the same way", async () => {
    const root = await projectWith("failed-with-ready", [task({ id: "TASK-0001", status: "failed" }), task({ id: "TASK-0002" })]);

    const result = await runLoopCommand({ target: root });

    expect(result.stopReason).toBe("blocker");
    expect(result.blockers[0]?.message).toContain("TASK-0001 is failed");
    expect(result.remainingReady).toContain("TASK-0002");
  });

  it("reports the repair limit as the boundary, with other work ready, and attempts nothing", async () => {
    const root = await projectWith("repair-with-ready", [task({ id: "TASK-0001" }), task({ id: "TASK-0002", filesLikelyTouched: ["tests/two.test.ts"] })]);
    await mkdir(join(root, ".hyperflow", "verification"), { recursive: true });
    await writeFile(join(root, ".hyperflow", "verification", "TASK-0001-implementation.json"), JSON.stringify({ taskId: "TASK-0001", attempts: [{}, {}, {}] }), "utf8");

    const result = await runLoopCommand({ target: root });

    expect(result.stopReason).toBe("repair-limit");
    expect(result.iterations).toEqual([]);
    expect(result.remainingReady).toEqual(["TASK-0002"]);
    expect(result.nextAction).toContain("will not attempt another repair");
  });

  it("names the missing approval as the next action at a checkpoint", async () => {
    const root = await project("checkpoint-action", { approvals: false });

    const result = await runLoopCommand({ target: root });

    expect(result.nextAction).toMatch(/Grant the missing approval \(.*SPECS_APPROVAL_REQUIRED/);
  });
});

describe("runLoopCommand --parallel", () => {
  it("refuses a parallel run with no executor instead of pretending to schedule", async () => {
    const root = await project("parallel-no-executor", { approvals: true });

    const result = await runLoopCommand({ target: root, parallel: 2 });

    expect(result.mode).toBe("parallel");
    expect(result.ok).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toContain("EXECUTOR_REQUIRED");
    expect(result.run).toBeNull();
    expect(result.iterations).toEqual([]);
  });

  it("refuses a concurrency outside the permitted range", async () => {
    const root = await project("parallel-range", { approvals: true });

    const result = await runLoopCommand({ target: root, parallel: 99, executor: () => undefined });

    expect(result.blockers.map((blocker) => blocker.code)).toContain("CONCURRENCY_INVALID");
    expect(result.blockers[0]?.message).toContain("1");
  });

  it("schedules disjoint ready tasks together and merges them in a deterministic order", async () => {
    const root = await projectWith("parallel-run", [
      task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
      task({ id: "TASK-0001", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/one.ts"] }),
      task({ id: "TASK-0002", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/two.ts"] })
    ]);
    const observed: string[] = [];
    const result = await runLoopCommand({
      target: root,
      parallel: 2,
      executor: async (scheduled, work) => {
        observed.push(`${scheduled.id}@${work.workingDirectory === root ? "root" : "copy"}`);
        await writeFile(join(work.workingDirectory, "src", `${scheduled.id}.txt`), scheduled.id, "utf8").catch(async () => {
          await mkdir(join(work.workingDirectory, "src"), { recursive: true });
          await writeFile(join(work.workingDirectory, "src", `${scheduled.id}.txt`), scheduled.id, "utf8");
        });
      }
    });

    expect(result.mode).toBe("parallel");
    expect(result.ok).toBe(true);
    expect(result.stopReason).toBe("completed");
    expect(result.run?.concurrency).toBe(2);
    expect(result.run?.mergeOrder).toEqual(["TASK-0001", "TASK-0002"]);
    expect(result.iterations.map((iteration) => iteration.taskId)).toEqual(["TASK-0001", "TASK-0002"]);
    // Each task ran in its own copy, not the project tree.
    expect(observed.every((entry) => entry.endsWith("@copy"))).toBe(true);
    for (const id of ["TASK-0001", "TASK-0002"]) {
      await expect(readFile(join(root, "src", `${id}.txt`), "utf8")).resolves.toBe(id);
    }
  });

  it("serialises a graph with no dependency data and says so", async () => {
    const root = await projectWith("parallel-no-deps", [
      task({ id: "TASK-0001", filesLikelyTouched: ["src/one.ts"] }),
      task({ id: "TASK-0002", filesLikelyTouched: ["src/two.ts"] })
    ]);

    const result = await runLoopCommand({ target: root, parallel: 4, executor: () => undefined });

    expect(result.run?.concurrency).toBe(1);
    expect(result.run?.warnings.join(" ")).toContain("No task declares a dependency");
  });

  it("serialises two tasks that declare the same file", async () => {
    const root = await projectWith("parallel-same-file", [
      task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
      task({ id: "TASK-0001", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/shared.ts"] }),
      task({ id: "TASK-0002", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/shared.ts"] })
    ]);
    const starts: number[] = [];
    let active = 0;
    let peak = 0;
    const result = await runLoopCommand({
      target: root,
      parallel: 2,
      executor: (scheduled) => {
        active += 1;
        peak = Math.max(peak, active);
        starts.push(active);
        active -= 1;
        void scheduled;
      }
    });

    expect(result.ok).toBe(true);
    expect(peak).toBe(1);
    expect(result.run?.waits.some((wait) => wait.kind === "file-lock")).toBe(true);
  });

  it("stops at a blocker when a scheduled task fails, naming it", async () => {
    const root = await projectWith("parallel-failure", [
      task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
      task({ id: "TASK-0001", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/one.ts"] }),
      task({ id: "TASK-0002", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/two.ts"] })
    ]);

    const result = await runLoopCommand({
      target: root,
      parallel: 2,
      executor: (scheduled) => {
        if (scheduled.id === "TASK-0001") throw new Error("the child session failed");
      }
    });

    expect(result.ok).toBe(false);
    expect(result.stopReason).toBe("blocker");
    expect(result.blockers.some((blocker) => blocker.code === "TASK_FAILED" && blocker.message.includes("TASK-0001"))).toBe(true);
  });

  it("keeps the sequential path when --parallel is 1", async () => {
    const root = await project("parallel-one", { approvals: true });

    const result = await runLoopCommand({ target: root, parallel: 1 });

    expect(result.mode).toBe("sequential");
    expect(result.run).toBeNull();
  });
});

async function projectWith(name: string, tasks: Task[], blocked: string[] = []): Promise<string> {
  const root = await project(name, { approvals: true });
  await new ArtifactRepository(root).writeTasks({ version: 1, tasks, blocked, completed: [] });
  return root;
}

async function project(name: string, options: { approvals: boolean; blocked?: boolean }): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-loop-${name}-`));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  const base: State = createInitialState(name, now);
  await repository.writeState({
    ...base,
    phase: "TEST_STRATEGY_READY",
    project: { ...base.project, root, stackStatus: "selected" },
    activePlanId: "PLAN-0001",
    approvals: { ...base.approvals, specsApproved: options.approvals, planApproved: options.approvals }
  });
  await repository.writeTasks({ version: 1, tasks: [task()], blocked: options.blocked === true ? ["TASK-0001"] : [], completed: [] });
  return root;
}

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "TASK-0001",
    title: "Implement",
    description: "Implement the feature.",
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
    acceptanceCriteria: ["Done."],
    filesLikelyTouched: ["tests/feature.test.ts"],
    related_specs: ["SPEC-0001"],
    related_decisions: [],
    depends_on: [],
    blocked_by: [],
    files: [],
    testRefs: [],
    ...overrides
  };
}
