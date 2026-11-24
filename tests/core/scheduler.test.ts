import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { groupTasksByFileConflicts, runParallelScheduler, type SchedulerTaskVerifier } from "../../src/core/scheduler.js";
import type { Task, TasksFile } from "../../src/core/schemas/index.js";

const tempRoots: string[] = [];
const fixturePath = join(process.cwd(), "fixtures", "parallel-task-project", ".hyperflow", "tasks.json");

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-scheduler-"));
  tempRoots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("parallel scheduler", () => {
  it("groups tasks with overlapping files into serialized conflict groups", async () => {
    const tasksFile = await readFixtureTasks();

    const groups = groupTasksByFileConflicts(tasksFile.tasks);

    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      id: "GROUP-0001",
      taskIds: ["TASK-0001", "TASK-0002"],
      files: ["src/component.ts", "src/shared.ts", "tests/shared.test.ts"],
      serialized: true,
      conflicts: [
        { taskId: "TASK-0001", files: ["src/shared.ts"] },
        { taskId: "TASK-0002", files: ["src/shared.ts"] }
      ]
    });
    expect(groups[1]).toMatchObject({
      id: "GROUP-0002",
      taskIds: ["TASK-0003"],
      files: ["src/isolated.ts"],
      serialized: false,
      conflicts: []
    });
  });

  it("serializes overlapping tasks while running independent groups in parallel", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    const fixture = await readFixtureTasks();
    // The scheduler refuses to infer independence from a graph with no
    // dependency data, so the fixture gains a completed prerequisite. Completed
    // tasks are neither candidates nor grouped, so the groups are unchanged.
    const [first] = fixture.tasks;
    if (first === undefined) throw new Error("fixture has no tasks");
    const prerequisite = { ...first, id: "TASK-0000", status: "completed" as const, filesLikelyTouched: ["src/base.ts"] };
    const tasksFile: TasksFile = {
      ...fixture,
      tasks: [prerequisite, ...fixture.tasks.map((task) => (task.id === "TASK-0003" ? { ...task, dependencies: ["TASK-0000"] } : task))]
    };
    await repository.writeTasks(tasksFile);
    const events: Array<{ taskId: string; event: "start" | "end"; at: number }> = [];

    const result = await runParallelScheduler(root, {
      repository,
      executor: async (task) => {
        events.push({ taskId: task.id, event: "start", at: Date.now() });
        await delay(40);
        events.push({ taskId: task.id, event: "end", at: Date.now() });
      }
    });

    const task1End = eventTime(events, "TASK-0001", "end");
    const task2Start = eventTime(events, "TASK-0002", "start");
    const task3Start = eventTime(events, "TASK-0003", "start");

    expect(task2Start).toBeGreaterThanOrEqual(task1End);
    expect(task3Start).toBeLessThan(task1End);
    expect(result.results).toHaveLength(3);
    expect(result.results.map((entry) => entry.status)).toEqual(["completed", "completed", "completed"]);
    expect(result.results.find((entry) => entry.taskId === "TASK-0001")?.conflictsWith).toEqual(["TASK-0002"]);
    await expect(readFile(join(root, ".hyperflow", "scheduler-results.json"), "utf8")).resolves.toContain("TASK-0003");
  });
});

describe("verification seam", () => {
  it("records a task complete when the verifier accepts it", async () => {
    const { root, repository } = await graphProject(["TASK-0001"]);
    const verifier: SchedulerTaskVerifier = () => ({ ok: true, reason: null });

    const run = await runParallelScheduler(root, { repository, isolate: false, concurrency: 1, verify: verifier });

    expect(run.results).toEqual([expect.objectContaining({ taskId: "TASK-0001", status: "completed", verified: true })]);
    expect(run.halted).toBe(false);
    expect(run.remaining).toEqual([]);
  });

  it("blocks a task the verifier rejects, halts, and reports the rest", async () => {
    const { root, repository } = await graphProject(["TASK-0001", "TASK-0002"]);
    const verifier: SchedulerTaskVerifier = () => ({ ok: false, reason: "the worker returned without finishing" });

    const run = await runParallelScheduler(root, { repository, isolate: false, concurrency: 1, verify: verifier });

    expect(run.results).toEqual([expect.objectContaining({ taskId: "TASK-0001", status: "blocked", verified: false })]);
    expect(run.halted).toBe(true);
    expect(run.remaining).toEqual(["TASK-0002"]);
    expect(run.dispatched).toBe(1);
  });

  it("keeps today's behaviour when no verifier is supplied", async () => {
    const { root, repository } = await graphProject(["TASK-0001"]);

    const run = await runParallelScheduler(root, { repository, isolate: false, concurrency: 1 });

    expect(run.results).toEqual([expect.objectContaining({ taskId: "TASK-0001", status: "completed", verified: null })]);
  });
});

describe("dispatch cap", () => {
  it("stops at exactly the cap and reports the remaining tasks", async () => {
    const { root, repository } = await graphProject(["TASK-0001", "TASK-0002", "TASK-0003", "TASK-0004"]);

    const run = await runParallelScheduler(root, { repository, isolate: false, concurrency: 1, maxTasks: 3 });

    expect(run.dispatched).toBe(3);
    expect(run.results.map((result) => result.taskId)).toEqual(["TASK-0001", "TASK-0002", "TASK-0003"]);
    expect(run.remaining).toEqual(["TASK-0004"]);
    expect(run.halted).toBe(false);
  });

  it("lets a partial batch finish when the cap lands mid-batch", async () => {
    const { root, repository } = await graphProject(["TASK-0001", "TASK-0002", "TASK-0003", "TASK-0004", "TASK-0005"]);

    const run = await runParallelScheduler(root, { repository, concurrency: 4, maxTasks: 2 });

    expect(run.dispatched).toBe(2);
    expect(run.results).toHaveLength(2);
    expect(run.remaining).toHaveLength(3);
  });

  it("runs the whole graph when no cap is set", async () => {
    const { root, repository } = await graphProject(["TASK-0001", "TASK-0002", "TASK-0003"]);

    const run = await runParallelScheduler(root, { repository, concurrency: 2 });

    expect(run.dispatched).toBe(3);
    expect(run.remaining).toEqual([]);
    expect(run.halted).toBe(false);
  });
});

describe("halt on failure", () => {
  it("stops a serial run after a worker throws", async () => {
    const { root, repository } = await graphProject(["TASK-0001", "TASK-0002", "TASK-0003"]);
    const ran: string[] = [];

    const run = await runParallelScheduler(root, {
      repository,
      isolate: false,
      concurrency: 1,
      executor: (current) => {
        ran.push(current.id);
        if (current.id === "TASK-0001") throw new Error("session failed");
      }
    });

    expect(ran).toEqual(["TASK-0001"]);
    expect(run.halted).toBe(true);
    expect(run.results).toEqual([expect.objectContaining({ taskId: "TASK-0001", status: "failed" })]);
    expect(run.remaining).toEqual(["TASK-0002", "TASK-0003"]);
  });

  it("drains in-flight work, blocks dependents, and starts no new batch", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    const tasks: TasksFile = {
      version: 1,
      blocked: [],
      completed: [],
      tasks: [
        task("TASK-0000", { status: "completed", filesLikelyTouched: ["src/anchor.ts"] }),
        task("TASK-0001", { dependencies: ["TASK-0000"] }),
        task("TASK-0002", { dependencies: ["TASK-0000"] }),
        task("TASK-0003", { dependencies: ["TASK-0001"] }),
        task("TASK-0004", { dependencies: ["TASK-0000"] })
      ]
    };
    await repository.writeTasks(tasks);
    const ran: string[] = [];

    const run = await runParallelScheduler(root, {
      repository,
      concurrency: 2,
      executor: (current) => {
        ran.push(current.id);
        if (current.id === "TASK-0001") throw new Error("session failed");
      }
    });

    expect(ran.sort()).toEqual(["TASK-0001", "TASK-0002"]);
    expect(run.halted).toBe(true);
    expect(run.results.find((result) => result.taskId === "TASK-0003")).toMatchObject({ status: "blocked", blockedBy: "TASK-0001" });
    expect(run.remaining).toEqual(["TASK-0004"]);
  });
});

async function graphProject(ids: string[]): Promise<{ root: string; repository: ArtifactRepository }> {
  const root = await tempRoot();
  const repository = new ArtifactRepository(root);
  await repository.writeTasks({
    version: 1,
    blocked: [],
    completed: [],
    tasks: [
      task("TASK-0000", { status: "completed", filesLikelyTouched: ["src/anchor.ts"] }),
      ...ids.map((id) => task(id, { dependencies: ["TASK-0000"], depends_on: ["TASK-0000"] }))
    ]
  });
  return { root, repository };
}

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: `Task ${id}`,
    description: `Work for ${id}.`,
    type: "implementation",
    priority: "medium",
    status: "pending",
    planId: "PLAN-0001",
    specIds: [],
    decisionIds: [],
    dependencies: [],
    expectedTests: [],
    risk: "low",
    parallelizable: false,
    acceptanceCriteria: ["Done."],
    filesLikelyTouched: [`src/${id.toLowerCase()}.ts`],
    related_specs: [],
    related_decisions: [],
    depends_on: [],
    blocked_by: [],
    files: [],
    testRefs: [],
    ...overrides
  };
}

async function readFixtureTasks(): Promise<TasksFile> {
  return JSON.parse(await readFile(fixturePath, "utf8")) as TasksFile;
}

function eventTime(events: Array<{ taskId: string; event: "start" | "end"; at: number }>, taskId: string, event: "start" | "end"): number {
  const match = events.find((entry) => entry.taskId === taskId && entry.event === event);
  if (match === undefined) {
    throw new Error(`Missing ${event} event for ${taskId}`);
  }

  return match.at;
}

async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
