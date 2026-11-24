import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import {
  MAX_CONCURRENCY,
  runParallelScheduler,
  validateTaskGraph,
  type SchedulerExecutor,
  type SchedulerRunResult
} from "../../src/core/scheduler.js";
import { createInitialState, type Task, type TasksFile } from "../../src/core/schemas/index.js";
import { registerWorkspaceRepository } from "../../src/core/workspace.js";

/**
 * Scenario tests for the parallel-execution spec. Each `describe` block maps
 * to one requirement; the graphs are built inline so the dependency structure
 * each scenario relies on is visible next to its assertions.
 */

const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-parallel-"));
  tempRoots.push(root);
  return root;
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

/** A completed task other tasks can depend on, so a graph carries dependency data. */
const anchor = task("TASK-0000", { status: "completed", filesLikelyTouched: ["src/anchor.ts"] });

async function project(tasks: Task[], withState = false): Promise<{ root: string; repository: ArtifactRepository }> {
  const root = await tempRoot();
  const repository = new ArtifactRepository(root);
  const tasksFile: TasksFile = { version: 1, tasks, blocked: [], completed: [] };
  await repository.writeTasks(tasksFile);
  if (withState) await repository.writeState(createInitialState("parallel", "2026-01-01T00:00:00.000Z"));
  return { root, repository };
}

type Event = { taskId: string; event: "start" | "end"; at: number };

function recordingExecutor(events: Event[], work: SchedulerExecutor = () => delay(30)): SchedulerExecutor {
  return async (current, context) => {
    events.push({ taskId: current.id, event: "start", at: performance.now() });
    try {
      await work(current, context);
    } finally {
      events.push({ taskId: current.id, event: "end", at: performance.now() });
    }
  };
}

function at(events: Event[], taskId: string, event: Event["event"]): number {
  const match = events.find((entry) => entry.taskId === taskId && entry.event === event);
  if (match === undefined) throw new Error(`Missing ${event} for ${taskId}`);
  return match.at;
}

function overlapped(events: Event[], left: string, right: string): boolean {
  return at(events, left, "start") < at(events, right, "end") && at(events, right, "start") < at(events, left, "end");
}

function resultFor(run: SchedulerRunResult, taskId: string) {
  const result = run.results.find((entry) => entry.taskId === taskId);
  if (result === undefined) throw new Error(`No result for ${taskId}`);
  return result;
}

async function writeInto(directory: string, file: string, content: string): Promise<void> {
  const path = join(directory, file);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, "utf8");
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

describe("dependency-safe start order", () => {
  it("never starts a dependent before its prerequisite, and hands it the merged prerequisite", async () => {
    const { root, repository } = await project([
      anchor,
      task("TASK-0001", { dependencies: ["TASK-0000"] }),
      task("TASK-0002", { dependencies: ["TASK-0001"] })
    ]);
    const events: Event[] = [];
    let seenByDependent: string | null = null;

    const run = await runParallelScheduler(root, {
      repository,
      executor: recordingExecutor(events, async (current, context) => {
        await delay(20);
        if (current.id === "TASK-0001") await writeInto(context.workingDirectory, "src/out.ts", "from TASK-0001\n");
        if (current.id === "TASK-0002") seenByDependent = await readFile(join(context.workingDirectory, "src/out.ts"), "utf8");
      })
    });

    expect(at(events, "TASK-0002", "start")).toBeGreaterThanOrEqual(at(events, "TASK-0001", "end"));
    expect(seenByDependent).toBe("from TASK-0001\n");
    expect(run.waits).toContainEqual(expect.objectContaining({ taskId: "TASK-0002", kind: "prerequisite", waitingFor: ["TASK-0001"] }));
    // The wait is recorded once, not once per scheduling round.
    expect(run.waits.filter((wait) => wait.taskId === "TASK-0002")).toHaveLength(1);
  });

  it("treats a dependency already complete in the task graph as satisfied", async () => {
    const { root, repository } = await project([anchor, task("TASK-0001", { dependencies: ["TASK-0000"] })]);
    const ran: string[] = [];

    const run = await runParallelScheduler(root, { repository, executor: (current) => void ran.push(current.id) });

    expect(ran).toEqual(["TASK-0001"]);
    expect(run.waits).toEqual([]);
    expect(run.results.map((entry) => entry.taskId)).toEqual(["TASK-0001"]);
  });

  it("blocks the dependents of a failed prerequisite and names it", async () => {
    const { root, repository } = await project([
      anchor,
      task("TASK-0001", { dependencies: ["TASK-0000"] }),
      task("TASK-0002", { dependencies: ["TASK-0001"] }),
      task("TASK-0003", { dependencies: ["TASK-0002"] })
    ]);
    const ran: string[] = [];

    const run = await runParallelScheduler(root, {
      repository,
      executor: (current) => {
        ran.push(current.id);
        if (current.id === "TASK-0001") throw new Error("compile failed");
      }
    });

    expect(ran).toEqual(["TASK-0001"]);
    expect(resultFor(run, "TASK-0001")).toMatchObject({ status: "failed", error: "compile failed" });
    expect(resultFor(run, "TASK-0002")).toMatchObject({ status: "blocked", blockedBy: "TASK-0001" });
    expect(resultFor(run, "TASK-0002").reason).toContain("TASK-0001 (failed)");
    expect(resultFor(run, "TASK-0003")).toMatchObject({ status: "blocked", blockedBy: "TASK-0002" });
    expect(resultFor(run, "TASK-0003").reason).toContain("TASK-0002 (blocked)");
  });

  it("blocks a dependent whose prerequisite is outside the run", async () => {
    const { root, repository } = await project([
      anchor,
      task("TASK-0001", { status: "skipped" }),
      task("TASK-0002", { dependencies: ["TASK-0001"] })
    ]);

    const run = await runParallelScheduler(root, { repository });

    expect(resultFor(run, "TASK-0002")).toMatchObject({ status: "blocked", blockedBy: "TASK-0001" });
    expect(resultFor(run, "TASK-0002").reason).toContain("TASK-0001 (skipped)");
  });
});

describe("task graph validation", () => {
  it("rejects an unknown dependency and a cycle, naming them, and leaves the graph untouched", async () => {
    expect(validateTaskGraph([task("TASK-0001", { dependencies: ["TASK-0009"] })]).errors).toEqual([
      "TASK-0001 depends on unknown task TASK-0009"
    ]);
    const cyclic = [task("TASK-0001", { dependencies: ["TASK-0002"] }), task("TASK-0002", { depends_on: ["TASK-0001"] })];
    expect(validateTaskGraph(cyclic).errors.join()).toContain("dependency cycle: TASK-0001 -> TASK-0002 -> TASK-0001");

    const { root, repository } = await project(cyclic);
    const before = await readFile(join(root, ".hyperflow", "tasks.json"), "utf8");
    await expect(runParallelScheduler(root, { repository })).rejects.toThrow(/previous task graph is preserved/);
    expect(await readFile(join(root, ".hyperflow", "tasks.json"), "utf8")).toBe(before);
  });
});

describe("conflict-free concurrency", () => {
  it("serializes tasks that declare the same file and records the pairing", async () => {
    const { root, repository } = await project([
      anchor,
      task("TASK-0001", { dependencies: ["TASK-0000"], filesLikelyTouched: ["src/shared.ts", "src/a.ts"] }),
      task("TASK-0002", { dependencies: ["TASK-0000"], filesLikelyTouched: ["src/shared.ts"] })
    ]);
    const events: Event[] = [];

    const run = await runParallelScheduler(root, { repository, executor: recordingExecutor(events) });

    expect(overlapped(events, "TASK-0001", "TASK-0002")).toBe(false);
    expect(run.groups[0]?.conflicts).toContainEqual({ taskId: "TASK-0002", files: ["src/shared.ts"] });
    expect(run.waits).toContainEqual(expect.objectContaining({ taskId: "TASK-0002", kind: "file-lock", waitingFor: ["TASK-0001"] }));
  });

  it("runs disjoint ready tasks together", async () => {
    const { root, repository } = await project([
      anchor,
      task("TASK-0001", { dependencies: ["TASK-0000"] }),
      task("TASK-0002", { dependencies: ["TASK-0000"] })
    ]);
    const events: Event[] = [];

    const run = await runParallelScheduler(root, { repository, executor: recordingExecutor(events) });

    expect(overlapped(events, "TASK-0001", "TASK-0002")).toBe(true);
    expect(resultFor(run, "TASK-0001").batch).toBe(resultFor(run, "TASK-0002").batch);
  });
});

describe("parallelizability is derived, not asserted", () => {
  it("serializes a graph with no dependency data and reports it", async () => {
    const { root, repository } = await project([
      task("TASK-0001", { parallelizable: true }),
      task("TASK-0002", { parallelizable: true })
    ]);
    const events: Event[] = [];

    const run = await runParallelScheduler(root, { repository, executor: recordingExecutor(events) });

    expect(overlapped(events, "TASK-0001", "TASK-0002")).toBe(false);
    expect(run.concurrency).toBe(1);
    expect(run.warnings.join("\n")).toContain("No task declares a dependency");
  });

  it("reports why a stored parallelizable flag was overridden", async () => {
    const { root, repository } = await project([
      anchor,
      task("TASK-0001", { dependencies: ["TASK-0000"] }),
      task("TASK-0002", { dependencies: ["TASK-0001"], parallelizable: true })
    ]);

    const run = await runParallelScheduler(root, { repository });

    expect(run.warnings.join("\n")).toMatch(/TASK-0002 is marked parallelizable but was not run concurrently: Waiting for prerequisite TASK-0001/);
  });

  it("serializes when isolation is turned off", async () => {
    const { root, repository } = await project([
      anchor,
      task("TASK-0001", { dependencies: ["TASK-0000"] }),
      task("TASK-0002", { dependencies: ["TASK-0000"] })
    ]);
    const events: Event[] = [];

    const run = await runParallelScheduler(root, { repository, isolate: false, executor: recordingExecutor(events) });

    expect(overlapped(events, "TASK-0001", "TASK-0002")).toBe(false);
    expect(run.warnings.join("\n")).toContain("Isolation is off");
  });
});

describe("isolated execution copies", () => {
  it("keeps concurrent edits invisible to each other until merge-back, from one base revision", async () => {
    const { root, repository } = await project([
      anchor,
      task("TASK-0001", { dependencies: ["TASK-0000"] }),
      task("TASK-0002", { dependencies: ["TASK-0000"] })
    ]);
    const seen = new Map<string, { other: boolean; revision: string; dir: string }>();

    const executor: SchedulerExecutor = async (current, context) => {
      const mine = current.id === "TASK-0001" ? "src/one.ts" : "src/two.ts";
      const theirs = current.id === "TASK-0001" ? "src/two.ts" : "src/one.ts";
      await writeInto(context.workingDirectory, mine, current.id);
      await delay(30);
      seen.set(current.id, { other: await exists(join(context.workingDirectory, theirs)), revision: context.baseRevision, dir: context.workingDirectory });
    };
    const run = await runParallelScheduler(root, { repository, executor });

    expect(seen.get("TASK-0001")?.other).toBe(false);
    expect(seen.get("TASK-0002")?.other).toBe(false);
    expect(seen.get("TASK-0001")?.revision).toBe(seen.get("TASK-0002")?.revision);
    expect(seen.get("TASK-0001")?.dir).not.toBe(root);
    expect(await readFile(join(root, "src", "one.ts"), "utf8")).toBe("TASK-0001");
    expect(await readFile(join(root, "src", "two.ts"), "utf8")).toBe("TASK-0002");
    expect(run.mergeOrder).toEqual(["TASK-0001", "TASK-0002"]);
    // Copies are cleaned up once merged.
    expect(await exists(seen.get("TASK-0001")?.dir ?? "")).toBe(false);
  });

  it("links the project's dependencies into the copy instead of copying or dropping them", async () => {
    const { root, repository } = await project([
      anchor,
      task("TASK-0001", { dependencies: ["TASK-0000"] })
    ]);
    // A project-local plugin resolves its package from node_modules; the copy
    // must be able to do the same or the child session has no tools.
    await mkdir(join(root, "node_modules", "opencode-hyperflow"), { recursive: true });
    await writeInto(root, "node_modules/opencode-hyperflow/package.json", "{\"name\":\"opencode-hyperflow\"}");

    let seenLink: string | null = null;
    const executor: SchedulerExecutor = async (_current, context) => {
      seenLink = await readFile(join(context.workingDirectory, "node_modules", "opencode-hyperflow", "package.json"), "utf8").catch(() => null);
    };
    const run = await runParallelScheduler(root, { repository, executor });

    expect(run.results.map((result) => result.status)).toEqual(["completed"]);
    expect(seenLink).toContain("opencode-hyperflow");
  });

  it("does not merge the caches a test run writes, so two tasks cannot collide on them", async () => {
    const { root, repository } = await project([
      anchor,
      task("TASK-0001", { dependencies: ["TASK-0000"], filesLikelyTouched: ["src/one.py"] }),
      task("TASK-0002", { dependencies: ["TASK-0000"], filesLikelyTouched: ["src/two.py"] })
    ]);

    // Both tasks run the tests, so both write the same cache files.
    const executor: SchedulerExecutor = async (current, context) => {
      await writeInto(context.workingDirectory, `src/${current.id === "TASK-0001" ? "one" : "two"}.py`, current.id);
      await writeInto(context.workingDirectory, ".pytest_cache/v/cache/lastfailed", "{}");
      await writeInto(context.workingDirectory, "src/__pycache__/module.cpython-314.pyc", "\u0000");
    };
    const run = await runParallelScheduler(root, { repository, executor });

    expect(run.results.map((result) => `${result.taskId}=${result.status}`)).toEqual(["TASK-0001=completed", "TASK-0002=completed"]);
    expect(run.mergeOrder).toEqual(["TASK-0001", "TASK-0002"]);
    expect(await readFile(join(root, "src", "one.py"), "utf8")).toBe("TASK-0001");
    expect(await readFile(join(root, "src", "two.py"), "utf8")).toBe("TASK-0002");
    expect(await exists(join(root, ".pytest_cache"))).toBe(false);
    expect(await exists(join(root, "src", "__pycache__"))).toBe(false);
  });
});

describe("deterministic merge-back", () => {
  it("produces the same tree and merge order regardless of which task finishes first", async () => {
    const trees: string[] = [];
    const orders: string[][] = [];
    for (const slowTask of ["TASK-0001", "TASK-0002"]) {
      const { root, repository } = await project([
        anchor,
        task("TASK-0001", { dependencies: ["TASK-0000"] }),
        task("TASK-0002", { dependencies: ["TASK-0000"] })
      ]);
      const run = await runParallelScheduler(root, {
        repository,
        executor: async (current, context) => {
          await delay(current.id === slowTask ? 40 : 5);
          await writeInto(context.workingDirectory, `src/${current.id}.ts`, current.id);
        }
      });
      orders.push(run.mergeOrder);
      trees.push(
        [await readFile(join(root, "src", "TASK-0001.ts"), "utf8"), await readFile(join(root, "src", "TASK-0002.ts"), "utf8")].join("|")
      );
    }
    expect(orders[0]).toEqual(orders[1]);
    expect(trees[0]).toBe(trees[1]);
  });

  it("blocks a task whose result conflicts with an already merged change, and preserves it", async () => {
    const { root, repository } = await project([
      anchor,
      // Declared files are disjoint, so both run; both then edit an undeclared file.
      task("TASK-0001", { dependencies: ["TASK-0000"] }),
      task("TASK-0002", { dependencies: ["TASK-0000"] })
    ], true);
    await writeInto(root, "src/config.ts", "original\n");

    const run = await runParallelScheduler(root, {
      repository,
      executor: async (current, context) => {
        // The later id finishes first: merge order must still follow the id.
        await delay(current.id === "TASK-0001" ? 30 : 5);
        await writeInto(context.workingDirectory, "src/config.ts", `${current.id}\n`);
      }
    });

    expect(resultFor(run, "TASK-0001")).toMatchObject({ status: "completed", changedFiles: ["src/config.ts"] });
    const blocked = resultFor(run, "TASK-0002");
    expect(blocked).toMatchObject({ status: "blocked", blockedBy: "TASK-0001", changedFiles: ["src/config.ts"] });
    expect(blocked.reason).toContain("src/config.ts");
    expect(await readFile(join(root, "src", "config.ts"), "utf8")).toBe("TASK-0001\n");
    expect(blocked.preservedCopy).not.toBeNull();
    expect(await readFile(join(blocked.preservedCopy ?? "", "src", "config.ts"), "utf8")).toBe("TASK-0002\n");
    tempRoots.push(dirname(blocked.preservedCopy ?? ""));

    const recorded = JSON.parse(await readFile(run.artifactPath, "utf8")) as SchedulerRunResult;
    expect(recorded.results.find((entry) => entry.taskId === "TASK-0002")?.status).toBe("blocked");
  });

  it("merges deletions and new directories", async () => {
    const { root, repository } = await project([anchor, task("TASK-0001", { dependencies: ["TASK-0000"] })]);
    await writeInto(root, "src/obsolete.ts", "old\n");

    await runParallelScheduler(root, {
      repository,
      executor: async (_current, context) => {
        await rm(join(context.workingDirectory, "src", "obsolete.ts"));
        await writeInto(context.workingDirectory, "src/deep/new/module.ts", "new\n");
      }
    });

    expect(await exists(join(root, "src", "obsolete.ts"))).toBe(false);
    expect(await readFile(join(root, "src", "deep", "new", "module.ts"), "utf8")).toBe("new\n");
  });
});

describe("resumable runs", () => {
  it("records in-flight tasks before they finish", async () => {
    const { root, repository } = await project([anchor, task("TASK-0001", { dependencies: ["TASK-0000"] })]);
    let midRun: SchedulerRunResult | null = null;

    await runParallelScheduler(root, {
      repository,
      executor: async () => {
        midRun = JSON.parse(await readFile(join(root, ".hyperflow", "scheduler-results.json"), "utf8")) as SchedulerRunResult;
      }
    });

    expect(midRun).toMatchObject({ finished: false, results: [expect.objectContaining({ taskId: "TASK-0001", status: "running" })] });
  });

  it("skips tasks recorded complete and re-executes the one left in flight", async () => {
    const tasks = [
      anchor,
      task("TASK-0001", { dependencies: ["TASK-0000"] }),
      task("TASK-0002", { dependencies: ["TASK-0001"] }),
      task("TASK-0003", { dependencies: ["TASK-0002"] }),
      task("TASK-0004", { dependencies: ["TASK-0003"] }),
      task("TASK-0005", { dependencies: ["TASK-0004"] })
    ];
    const { root, repository } = await project(tasks);
    // Interrupt the first run while TASK-0004 is in flight.
    const interrupted = runParallelScheduler(root, {
      repository,
      executor: (current) => {
        if (current.id === "TASK-0004") throw new Error("process killed");
      }
    });
    await interrupted;
    const artifactPath = join(root, ".hyperflow", "scheduler-results.json");
    const recorded = JSON.parse(await readFile(artifactPath, "utf8")) as SchedulerRunResult;
    // Rewrite the outcome as an interruption would have left it: started, never finished.
    const asInterrupted: SchedulerRunResult = {
      ...recorded,
      finished: false,
      results: recorded.results
        .filter((entry) => entry.taskId !== "TASK-0005")
        .map((entry) => (entry.taskId === "TASK-0004" ? { ...entry, status: "running", error: null, reason: null } : entry))
    };
    await writeFile(artifactPath, JSON.stringify(asInterrupted), "utf8");

    const ran: string[] = [];
    const resumed = await runParallelScheduler(root, { repository, resume: true, executor: (current) => void ran.push(current.id) });

    expect(ran).toEqual(["TASK-0004", "TASK-0005"]);
    expect(resumed.results.filter((entry) => entry.status === "skipped").map((entry) => entry.taskId)).toEqual([
      "TASK-0001",
      "TASK-0002",
      "TASK-0003"
    ]);
    expect(resumed.warnings.join("\n")).toMatch(/Discarded the partial attempt of TASK-0004/);
    expect(resumed.finished).toBe(true);

    // A second resume keeps treating the skipped tasks as done.
    const again: string[] = [];
    await runParallelScheduler(root, { repository, resume: true, executor: (current) => void again.push(current.id) });
    expect(again).toEqual([]);
  });
});

describe("bounded, configurable concurrency", () => {
  it.each([0, -1, MAX_CONCURRENCY + 1, 1.5, Number.NaN])("refuses %s and names the permitted range", async (value) => {
    const { root, repository } = await project([anchor, task("TASK-0001", { dependencies: ["TASK-0000"] })]);
    await expect(runParallelScheduler(root, { repository, concurrency: value })).rejects.toThrow(
      `permitted range 1–${String(MAX_CONCURRENCY)}`
    );
  });

  it("never runs more tasks at once than the limit and records the queue", async () => {
    const ids = ["TASK-0001", "TASK-0002", "TASK-0003", "TASK-0004", "TASK-0005"];
    const { root, repository } = await project([anchor, ...ids.map((id) => task(id, { dependencies: ["TASK-0000"] }))]);
    let active = 0;
    let peak = 0;

    const run = await runParallelScheduler(root, {
      repository,
      concurrency: 2,
      executor: async () => {
        active += 1;
        peak = Math.max(peak, active);
        await delay(15);
        active -= 1;
      }
    });

    expect(peak).toBe(2);
    expect(run.concurrency).toBe(2);
    expect(run.waits.filter((wait) => wait.kind === "concurrency").map((wait) => wait.taskId)).toEqual(["TASK-0003", "TASK-0004", "TASK-0005"]);
  });
});

describe("every outcome is recorded", () => {
  it("accounts for a mixed run in the artifact and the project metrics, each task exactly once", async () => {
    const { root, repository } = await project([
      anchor,
      task("TASK-0001", { dependencies: ["TASK-0000"] }),
      task("TASK-0002", { dependencies: ["TASK-0000"] }),
      task("TASK-0003", { dependencies: ["TASK-0000"] }),
      task("TASK-0004", { dependencies: ["TASK-0002"] })
    ], true);
    await writeInto(root, "src/config.ts", "original\n");

    const run = await runParallelScheduler(root, {
      repository,
      executor: async (current, context) => {
        if (current.id === "TASK-0002") throw new Error("tests failed");
        // TASK-0001 and TASK-0003 both edit an undeclared file: TASK-0003 conflicts.
        await writeInto(context.workingDirectory, "src/config.ts", current.id);
      }
    });

    const recorded = JSON.parse(await readFile(run.artifactPath, "utf8")) as SchedulerRunResult;
    expect(recorded.results.map((entry) => entry.taskId).sort()).toEqual(["TASK-0001", "TASK-0002", "TASK-0003", "TASK-0004"]);
    const statuses = Object.fromEntries(recorded.results.map((entry) => [entry.taskId, entry.status]));
    expect(statuses).toEqual({ "TASK-0001": "completed", "TASK-0002": "failed", "TASK-0003": "blocked", "TASK-0004": "blocked" });
    expect(recorded.results.every((entry) => entry.status === "completed" || entry.reason !== null)).toBe(true);
    const preserved = recorded.results.find((entry) => entry.taskId === "TASK-0003")?.preservedCopy;
    if (preserved) tempRoots.push(dirname(preserved));

    const state = await repository.readState();
    expect(state?.metrics).toMatchObject({ tasksCompleted: 1, tasksFailed: 1, tasksBlocked: 2 });
  });
});

describe("workspace repository boundaries", () => {
  it("refuses a run with a task naming an unregistered repository", async () => {
    const { root, repository } = await project([anchor, task("TASK-0001", { repo: "billing", dependencies: ["TASK-0000"] })]);

    await expect(runParallelScheduler(root, { repository })).rejects.toThrow(/TASK-0001 names unregistered repository "billing"/);
  });

  it("dispatches a task into its own repository and merges back there only", async () => {
    const { root, repository } = await project([
      anchor,
      task("TASK-0001", { repo: "api", dependencies: ["TASK-0000"], filesLikelyTouched: ["src/index.ts"] }),
      task("TASK-0002", { dependencies: ["TASK-0000"], filesLikelyTouched: ["src/index.ts"] })
    ]);
    await writeInto(root, "services/api/package.json", "{}\n");
    await registerWorkspaceRepository({ targetDir: root, name: "api", path: "services/api" });
    const contexts = new Map<string, string>();
    const events: Event[] = [];

    const run = await runParallelScheduler(root, {
      repository,
      executor: recordingExecutor(events, async (current, context) => {
        contexts.set(current.id, context.repository);
        await delay(20);
        await writeInto(context.workingDirectory, "src/index.ts", current.id);
      })
    });

    expect(contexts.get("TASK-0001")).toBe("api");
    expect(contexts.get("TASK-0002")).toBe("root");
    // The same relative path in two repositories is two different files.
    expect(overlapped(events, "TASK-0001", "TASK-0002")).toBe(true);
    expect(await readFile(join(root, "services", "api", "src", "index.ts"), "utf8")).toBe("TASK-0001");
    expect(await readFile(join(root, "src", "index.ts"), "utf8")).toBe("TASK-0002");
    expect(resultFor(run, "TASK-0001").repository).toBe("api");
  });

  it("blocks a task that modifies a different registered repository", async () => {
    const { root, repository } = await project([anchor, task("TASK-0001", { dependencies: ["TASK-0000"] })]);
    await writeInto(root, "services/api/package.json", "{}\n");
    await registerWorkspaceRepository({ targetDir: root, name: "api", path: "services/api" });

    const run = await runParallelScheduler(root, {
      repository,
      executor: async (_current, context) => {
        await writeInto(context.workingDirectory, "services/api/package.json", "{\"tampered\":true}\n");
      }
    });

    const result = resultFor(run, "TASK-0001");
    expect(result.status).toBe("blocked");
    expect(result.reason).toContain("services/api/package.json");
    expect(await readFile(join(root, "services", "api", "package.json"), "utf8")).toBe("{}\n");
    if (result.preservedCopy) tempRoots.push(dirname(result.preservedCopy));
  });
});

async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
