import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState, type State, type Task } from "../../../src/core/schemas/index.js";
import { runLoopCommand, recordHostPendingApprovals } from "../../../src/workflows/commands/loop.js";
import { parseLoopInvocation } from "../../../src/plugin/command-registry.js";
import { hf_request_approval } from "../../../src/tools/approvals.js";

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
        await markComplete(work.workingDirectory, scheduled.id);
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
      executor: async (scheduled, work) => {
        active += 1;
        peak = Math.max(peak, active);
        starts.push(active);
        await markComplete(work.workingDirectory, scheduled.id);
        active -= 1;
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

describe("runLoopCommand --serial", () => {
  it("runs the graph to completion one task at a time", async () => {
    const root = await projectWith("serial-done", [
      task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
      task({ id: "TASK-0001", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/one.ts"] }),
      task({ id: "TASK-0002", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/two.ts"] })
    ]);
    let active = 0;
    let peak = 0;

    const result = await runLoopCommand({
      target: root,
      serial: true,
      executor: async (scheduled, work) => {
        active += 1;
        peak = Math.max(peak, active);
        await markComplete(work.workingDirectory, scheduled.id);
        active -= 1;
      }
    });

    expect(result.mode).toBe("serial");
    expect(result.ok).toBe(true);
    expect(result.stopReason).toBe("completed");
    expect(result.dispatched).toBe(2);
    expect(result.completed).toBe(2);
    expect(result.failed).toBe(0);
    expect(result.remaining).toEqual([]);
    expect(result.run?.concurrency).toBe(1);
    expect(peak).toBe(1);
  });

  it("stops after N dispatches and reports the tasks it left", async () => {
    const root = await projectWith("serial-cap", [
      task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
      task({ id: "TASK-0001", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/one.ts"] }),
      task({ id: "TASK-0002", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/two.ts"] }),
      task({ id: "TASK-0003", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/three.ts"] })
    ]);
    const dispatched: string[] = [];

    const result = await runLoopCommand({
      target: root,
      serial: true,
      serialCap: 2,
      executor: async (scheduled, work) => {
        dispatched.push(scheduled.id);
        await markComplete(work.workingDirectory, scheduled.id);
      }
    });

    expect(result.ok).toBe(true);
    expect(result.stopReason).toBe("task-cap");
    expect(result.dispatched).toBe(2);
    expect(result.completed).toBe(2);
    expect(dispatched).toEqual(["TASK-0001", "TASK-0002"]);
    expect(result.remaining).toEqual(["TASK-0003"]);
    expect(result.remainingReady).toEqual(["TASK-0003"]);
    expect(result.nextAction).toContain("--serial");
  });

  it("counts a failed dispatch toward the cap and stops", async () => {
    const root = await projectWith("serial-cap-failure", [
      task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
      task({ id: "TASK-0001", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/one.ts"] }),
      task({ id: "TASK-0002", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/two.ts"] })
    ]);

    const result = await runLoopCommand({
      target: root,
      serial: true,
      serialCap: 1,
      executor: () => {
        throw new Error("the worker crashed");
      }
    });

    expect(result.stopReason).toBe("blocker");
    // The cap was one attempt, and the failed attempt consumed it.
    expect(result.dispatched).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.blockers.some((blocker) => blocker.code === "TASK_FAILED" && blocker.message.includes("TASK-0001"))).toBe(true);
    expect(result.remaining).toEqual(["TASK-0002"]);
  });

  it("rejects a non-positive or non-integer cap before dispatching", async () => {
    const root = await project("serial-invalid-cap", { approvals: true });
    const dispatched: string[] = [];
    const executor = (scheduled: { id: string }) => {
      dispatched.push(scheduled.id);
    };

    const zero = await runLoopCommand({ target: root, serial: true, serialCap: 0, executor });
    const negative = await runLoopCommand({ target: root, serial: true, serialCap: -1, executor });
    const fraction = await runLoopCommand({ target: root, serial: true, serialCapError: "--serial expects a positive integer task cap; received \"1.5\".", executor });

    for (const result of [zero, negative, fraction]) {
      expect(result.blockers[0]?.code).toBe("SERIAL_CAP_INVALID");
      expect(result.dispatched).toBe(0);
    }
    expect(dispatched).toEqual([]);
  });

  it("rejects --serial combined with --parallel before any worker starts", async () => {
    const root = await project("mode-conflict", { approvals: true });
    const dispatched: string[] = [];
    const invocation = parseLoopInvocation("--serial 2 --parallel 3");

    const result = await runLoopCommand({
      target: root,
      serial: invocation.serial,
      serialCap: invocation.serialCap,
      parallel: invocation.parallel,
      executor: (scheduled: { id: string }) => {
        dispatched.push(scheduled.id);
      }
    });

    expect(result.mode).toBe("conflict");
    expect(result.blockers.map((blocker) => blocker.code)).toContain("MODE_CONFLICT");
    expect(result.dispatched).toBe(0);
    expect(dispatched).toEqual([]);
  });

  it("reports --auto as MODE_UNKNOWN with --serial as the replacement", async () => {
    const root = await project("mode-unknown", { approvals: true });

    const result = await runLoopCommand({ target: root, unknownMode: "--auto" });

    expect(result.blockers[0]?.code).toBe("MODE_UNKNOWN");
    expect(result.blockers[0]?.message).toContain("--serial");
    expect(result.dispatched).toBe(0);
  });

  it("keeps the default invocation a one-task starter", async () => {
    const root = await redProject("default-one-task");

    const result = await runLoopCommand({ target: root });

    expect(result.mode).toBe("sequential");
    expect(result.dispatched).toBe(1);
    expect(result.completed).toBe(0);
    expect(result.blockers.map((blocker) => blocker.code)).toContain("MODEL_STEP_REQUIRED");
  });
});

describe("per-task verification and approvals", () => {
  it("reports a worker that returns without completing as EXECUTOR_INCOMPLETE", async () => {
    const root = await projectWith("verify-incomplete", [
      task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
      task({ id: "TASK-0001", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/one.ts"] })
    ]);

    const result = await runLoopCommand({ target: root, serial: true, executor: () => undefined });

    expect(result.ok).toBe(false);
    expect(result.stopReason).toBe("blocker");
    expect(result.completed).toBe(0);
    expect(result.blockers.some((blocker) => blocker.code === "EXECUTOR_INCOMPLETE" && blocker.message.includes("TASK-0001"))).toBe(true);
    const tasks = await new ArtifactRepository(root).readTasks();
    expect(tasks?.tasks.find((candidate) => candidate.id === "TASK-0001")?.status).toBe("pending");
  });

  it("refuses a completed task with no implementation evidence", async () => {
    const root = await projectWith("verify-missing-evidence", [
      task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
      task({ id: "TASK-0001", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/one.ts"] })
    ]);

    const result = await runLoopCommand({
      target: root,
      serial: true,
      executor: async (_scheduled, work) => {
        const repository = new ArtifactRepository(work.workingDirectory);
        const tasks = await repository.readTasks();
        if (tasks === null) throw new Error("no tasks");
        await repository.writeTasks({
          ...tasks,
          completed: [...tasks.completed, "TASK-0001"],
          tasks: tasks.tasks.map((candidate) => (candidate.id === "TASK-0001" ? { ...candidate, status: "passed" } : candidate))
        });
      }
    });

    expect(result.ok).toBe(false);
    expect(result.blockers.some((blocker) => blocker.code === "EXECUTOR_INCOMPLETE" && blocker.message.includes("no implementation evidence"))).toBe(true);
  });

  it("refuses a completed task whose last recorded test failed", async () => {
    const root = await projectWith("verify-red", [
      task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
      task({ id: "TASK-0001", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/one.ts"] })
    ]);

    const result = await runLoopCommand({
      target: root,
      serial: true,
      executor: async (_scheduled, work) => {
        const repository = new ArtifactRepository(work.workingDirectory);
        const tasks = await repository.readTasks();
        if (tasks === null) throw new Error("no tasks");
        await repository.writeTasks({
          ...tasks,
          completed: [...tasks.completed, "TASK-0001"],
          tasks: tasks.tasks.map((candidate) => (candidate.id === "TASK-0001" ? { ...candidate, status: "passed" } : candidate))
        });
        await mkdir(join(work.workingDirectory, ".hyperflow", "verification"), { recursive: true });
        await writeFile(
          join(work.workingDirectory, ".hyperflow", "verification", "TASK-0001-implementation.json"),
          JSON.stringify({
            taskId: "TASK-0001",
            testCommand: "npm test",
            red: null,
            attempts: [{ attempt: 1, changedFiles: [], summary: null, test: { ...greenTest(), ok: false, exitCode: 1 }, failure: null }],
            changedFiles: [],
            evidencePath: ""
          }),
          "utf8"
        );
      }
    });

    expect(result.ok).toBe(false);
    expect(result.blockers.some((blocker) => blocker.code === "EXECUTOR_INCOMPLETE" && blocker.message.includes("last recorded test failed"))).toBe(true);
  });

  it("reports a worker that stopped for a pending approval as APPROVAL_REQUIRED with the request id", async () => {
    const root = await projectWith("verify-approval", [
      task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
      task({ id: "TASK-0001", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/one.ts"] })
    ]);

    const result = await runLoopCommand({
      target: root,
      serial: true,
      executor: async (_scheduled, work) => {
        await hf_request_approval({ targetDir: work.workingDirectory, kind: "dependency", resources: ["left-pad"] });
      }
    });

    const state = await new ArtifactRepository(root).readState();
    const pending = state?.approvals.records.filter((record) => record.status === "pending") ?? [];
    expect(pending).toHaveLength(1);
    expect(result.blockers.some((blocker) => blocker.code === "APPROVAL_REQUIRED" && blocker.message.includes(pending[0]?.id ?? "missing"))).toBe(true);
    expect(result.approvals[0]).toMatchObject({ kind: "dependency", id: pending[0]?.id, resources: ["left-pad"] });
    // The loop records and reports the request; it never resolves it.
    expect(pending[0]?.status).toBe("pending");
  });

  it("reports a host permission prompt left open as APPROVAL_REQUIRED with the host request id", async () => {
    const root = await projectWith("verify-host-approval", [
      task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
      task({ id: "TASK-0001", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/one.ts"] })
    ]);

    const result = await runLoopCommand({
      target: root,
      serial: true,
      executor: async (_scheduled, work) => {
        await recordHostPendingApprovals(work.workingDirectory, "TASK-0001", [
          { id: "perm_host_1", action: "bash", resources: ["npm install left-pad"] }
        ]);
      }
    });

    expect(result.blockers.some((blocker) => blocker.code === "APPROVAL_REQUIRED" && blocker.message.includes("perm_host_1"))).toBe(true);
    // The host prompt belongs to the host; no HyperFlow record was invented for it.
    expect(result.approvals).toEqual([]);
  });

  it("records a pending approval for a missing preflight approval and reuses it", async () => {
    const root = await project("approval-request", { approvals: false });

    const first = await runLoopCommand({ target: root });
    expect(first.approvals.map((approval) => approval.kind).sort()).toEqual(["plan", "specs"]);
    const afterFirst = await new ArtifactRepository(root).readState();
    const pendingFirst = afterFirst?.approvals.records.filter((record) => record.status === "pending") ?? [];
    expect(pendingFirst).toHaveLength(2);

    const second = await runLoopCommand({ target: root });
    expect(second.approvals).toHaveLength(2);
    expect(second.approvals.every((approval) => approval.reused)).toBe(true);

    const afterSecond = await new ArtifactRepository(root).readState();
    expect(afterSecond?.approvals.records.filter((record) => record.status === "pending")).toHaveLength(2);
  });
});

describe("parallel concurrency and failure", () => {
  it("runs N disjoint tasks at the same time, proven by a barrier", async () => {
    const root = await projectWith("parallel-barrier", [
      task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
      ...["0001", "0002", "0003", "0004"].map((suffix) =>
        task({ id: `TASK-${suffix}`, dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: [`src/${suffix}.ts`] })
      )
    ]);
    let active = 0;
    let peak = 0;
    let release: (() => void) | null = null;
    const allActive = new Promise<void>((resolve) => {
      release = resolve;
    });

    const result = await runLoopCommand({
      target: root,
      parallel: 4,
      executor: async (scheduled, work) => {
        active += 1;
        peak = Math.max(peak, active);
        if (active === 4) release?.();
        await allActive;
        await markComplete(work.workingDirectory, scheduled.id);
        active -= 1;
      }
    });

    expect(result.ok).toBe(true);
    expect(result.completed).toBe(4);
    expect(peak).toBe(4);
  });

  it("drains in-flight parallel work, starts no new batch, and reports the failure", async () => {
    const root = await projectWith("parallel-drain", [
      task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
      task({ id: "TASK-0001", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/one.ts"] }),
      task({ id: "TASK-0002", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/two.ts"] }),
      task({ id: "TASK-0003", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/three.ts"] }),
      task({ id: "TASK-0004", dependencies: ["TASK-0001"], depends_on: ["TASK-0001"], filesLikelyTouched: ["src/four.ts"] })
    ]);
    const ran: string[] = [];

    const result = await runLoopCommand({
      target: root,
      parallel: 2,
      executor: async (scheduled, work) => {
        ran.push(scheduled.id);
        if (scheduled.id === "TASK-0001") throw new Error("the child session failed");
        await markComplete(work.workingDirectory, scheduled.id);
      }
    });

    expect(ran.sort()).toEqual(["TASK-0001", "TASK-0002"]);
    expect(result.ok).toBe(false);
    expect(result.stopReason).toBe("blocker");
    expect(result.failed).toBe(1);
    expect(result.completed).toBe(1);
    expect(result.run?.halted).toBe(true);
    expect(result.remaining).toEqual(["TASK-0003"]);
    expect(result.blockers.some((blocker) => blocker.code === "TASK_FAILED" && blocker.message.includes("TASK-0001"))).toBe(true);
    expect(result.blockers.some((blocker) => blocker.code === "TASK_BLOCKED" && blocker.message.includes("TASK-0004"))).toBe(true);
  });
});

describe("end-to-end loop matrix", () => {
  const graph = () => [
    task({ id: "TASK-0000", status: "completed", filesLikelyTouched: ["src/zero.ts"] }),
    task({ id: "TASK-0001", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/one.ts"] }),
    task({ id: "TASK-0002", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/two.ts"] }),
    task({ id: "TASK-0003", dependencies: ["TASK-0000"], depends_on: ["TASK-0000"], filesLikelyTouched: ["src/three.ts"] })
  ];
  const complete = async (scheduled: { id: string }, work: { workingDirectory: string }) => {
    await markComplete(work.workingDirectory, scheduled.id);
  };

  it("covers the serial, parallel, cap, conflict, incomplete, failure and approval outcomes", async () => {
    const serial = await runLoopCommand({ target: await projectWith("matrix-serial", graph()), serial: true, executor: complete });
    expect(serial).toMatchObject({ mode: "serial", stopReason: "completed", dispatched: 3, completed: 3, failed: 0 });
    expect(serial.remaining).toEqual([]);

    const cap = await runLoopCommand({ target: await projectWith("matrix-cap", graph()), serial: true, serialCap: 2, executor: complete });
    expect(cap).toMatchObject({ mode: "serial", stopReason: "task-cap", dispatched: 2, completed: 2 });
    expect(cap.remaining).toHaveLength(1);

    const parallel = await runLoopCommand({ target: await projectWith("matrix-parallel", graph()), parallel: 2, executor: complete });
    expect(parallel).toMatchObject({ mode: "parallel", stopReason: "completed", dispatched: 3, completed: 3 });
    expect(parallel.run?.concurrency).toBe(2);

    const conflict = await runLoopCommand({ target: await projectWith("matrix-conflict", graph()), serial: true, parallel: 2, executor: complete });
    expect(conflict).toMatchObject({ mode: "conflict", stopReason: "blocker", dispatched: 0 });
    expect(conflict.blockers.map((blocker) => blocker.code)).toContain("MODE_CONFLICT");

    const incomplete = await runLoopCommand({ target: await projectWith("matrix-incomplete", graph()), serial: true, executor: () => undefined });
    expect(incomplete).toMatchObject({ stopReason: "blocker", dispatched: 1, completed: 0 });
    expect(incomplete.blockers.map((blocker) => blocker.code)).toContain("EXECUTOR_INCOMPLETE");
    expect(incomplete.remaining).toHaveLength(2);

    const failed = await runLoopCommand({
      target: await projectWith("matrix-failure", graph()),
      serial: true,
      executor: () => {
        throw new Error("the worker crashed");
      }
    });
    expect(failed).toMatchObject({ stopReason: "blocker", dispatched: 1, failed: 1 });
    expect(failed.blockers.map((blocker) => blocker.code)).toContain("TASK_FAILED");
    expect(failed.remaining).toHaveLength(2);

    const approvalRoot = await projectWith("matrix-approval", graph());
    const approval = await runLoopCommand({
      target: approvalRoot,
      serial: true,
      executor: async (_scheduled, work) => {
        await hf_request_approval({ targetDir: work.workingDirectory, kind: "migration", resources: ["2026-11-add-column"] });
      }
    });
    expect(approval).toMatchObject({ stopReason: "blocker", dispatched: 1, completed: 0 });
    expect(approval.blockers.map((blocker) => blocker.code)).toContain("APPROVAL_REQUIRED");
    expect(approval.approvals[0]).toMatchObject({ kind: "migration", resources: ["2026-11-add-column"] });
    expect(approval.remaining).toHaveLength(2);
    const state = await new ArtifactRepository(approvalRoot).readState();
    expect(state?.approvals.records.filter((record) => record.status === "pending")).toHaveLength(1);
    expect(state?.approvals.records.every((record) => record.status !== "approved")).toBe(true);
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

/**
 * A project where a task can actually begin: a test command that fails, a test
 * map, and the approvals the implementation preflight requires. The default
 * loop path stops after `hf_begin_task`, so this is what proves the one-task
 * starter still starts exactly one task.
 */
async function redProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-loop-${name}-`));
  roots.push(root);
  await mkdir(join(root, ".hyperflow", "specs"), { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify({ name, scripts: { test: "node -e \"process.exit(1)\"" } }), "utf8");
  const repository = new ArtifactRepository(root);
  const base: State = createInitialState(name, now);
  await repository.writeState({
    ...base,
    phase: "TEST_STRATEGY_READY",
    project: { ...base.project, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", stackStatus: "selected" },
    activePlanId: "PLAN-0001",
    approvals: { ...base.approvals, specsApproved: true, planApproved: true }
  });
  await repository.writeTestMap({
    version: 1,
    language: "TypeScript",
    framework: "Vitest",
    packageManager: "npm",
    unit: "npm test",
    integration: null,
    bdd: null,
    property: null,
    fuzz: null,
    coverage: null,
    lint: null,
    typecheck: null,
    commands: {},
    missingDependencies: []
  });
  await repository.writeTasks({ version: 1, tasks: [task()], blocked: [], completed: [] });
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

/** A green test run, shaped like the evidence `hf_record_attempt` writes. */
function greenTest() {
  return {
    ok: true,
    command: "npm test",
    exitCode: 0,
    signal: null,
    stdout: "",
    stderr: "",
    durationMs: 1,
    startedAt: now,
    finishedAt: now,
    logPath: null
  };
}

/**
 * Marks a task complete in the working directory the worker was given, as a
 * real worker does through `hf_complete_task`: the graph records it and the
 * evidence records a green attempt. Verification reads exactly these two.
 */
async function markComplete(directory: string, taskId: string): Promise<void> {
  const repository = new ArtifactRepository(directory);
  const tasks = await repository.readTasks();
  if (tasks === null) throw new Error(`no tasks.json in ${directory}`);
  await repository.writeTasks({
    ...tasks,
    completed: [...new Set([...tasks.completed, taskId])],
    tasks: tasks.tasks.map((candidate) => (candidate.id === taskId ? { ...candidate, status: "passed" } : candidate))
  });
  await mkdir(join(directory, ".hyperflow", "verification"), { recursive: true });
  await writeFile(
    join(directory, ".hyperflow", "verification", `${taskId}-implementation.json`),
    JSON.stringify({
      taskId,
      testCommand: "npm test",
      red: null,
      attempts: [{ attempt: 1, changedFiles: [], summary: null, test: greenTest(), failure: null }],
      changedFiles: [],
      evidencePath: ""
    }),
    "utf8"
  );
}
