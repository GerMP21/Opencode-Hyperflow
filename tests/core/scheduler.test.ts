import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { groupTasksByFileConflicts, runParallelScheduler } from "../../src/core/scheduler.js";
import type { TasksFile } from "../../src/core/schemas/index.js";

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
