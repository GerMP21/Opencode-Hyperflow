import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState, type SpecFrontmatter } from "../../src/core/schemas/index.js";
import { runParallelScheduler } from "../../src/core/scheduler.js";
import { hf_write_plan } from "../../src/tools/planning.js";
import { appendGeneratedTask, hf_write_tasks } from "../../src/tools/tasks.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("generated task graph scheduling", () => {
  it("runs declared-independent disjoint tasks concurrently", async () => {
    const { root, repository } = await generatedGraph("generated-independent", { "SPEC-0001": [], "SPEC-0002": [] });
    const events: Array<{ taskId: string; event: "start" | "end"; at: number }> = [];

    const run = await runParallelScheduler(root, {
      repository,
      concurrency: 2,
      executor: async (task) => {
        events.push({ taskId: task.id, event: "start", at: Date.now() });
        await delay(100);
        events.push({ taskId: task.id, event: "end", at: Date.now() });
      }
    });

    const firstStart = eventTime(events, "TASK-0001", "start");
    const secondStart = eventTime(events, "TASK-0002", "start");
    const firstEnd = eventTime(events, "TASK-0001", "end");
    const secondEnd = eventTime(events, "TASK-0002", "end");

    expect(secondStart).toBeLessThan(firstEnd);
    expect(firstStart).toBeLessThan(secondEnd);
    expect(run.results.map((result) => result.status)).toEqual(["completed", "completed"]);
    expect(run.groups.every((group) => !group.serialized)).toBe(true);
  });

  it("starts a dependent generated task after its prerequisite finishes", async () => {
    const { root, repository } = await generatedGraph("generated-dependent", { "SPEC-0001": [], "SPEC-0002": ["SPEC-0001"] });
    const events: Array<{ taskId: string; event: "start" | "end"; at: number }> = [];

    const run = await runParallelScheduler(root, {
      repository,
      isolate: false,
      concurrency: 2,
      executor: async (task) => {
        events.push({ taskId: task.id, event: "start", at: Date.now() });
        await delay(30);
        events.push({ taskId: task.id, event: "end", at: Date.now() });
      }
    });

    expect(eventTime(events, "TASK-0002", "start")).toBeGreaterThanOrEqual(eventTime(events, "TASK-0001", "end"));
    expect(run.results.map((result) => result.taskId)).toEqual(["TASK-0001", "TASK-0002"]);
  });

  it("renders the dependency edges into the task DAG artifact", async () => {
    const dependent = await generatedGraph("dag-dependent", { "SPEC-0001": [], "SPEC-0002": ["SPEC-0001"] });
    const dependentDag = await readFile(join(dependent.root, ".hyperflow", "task-dag.mmd"), "utf8");
    expect(dependentDag).toContain("TASK_0001 --> TASK_0002");

    const independent = await generatedGraph("dag-independent", { "SPEC-0001": [], "SPEC-0002": [] });
    const independentDag = await readFile(join(independent.root, ".hyperflow", "task-dag.mmd"), "utf8");
    expect(independentDag).not.toContain("-->");
  });

  it("keeps declared independence after a workflow task is appended", async () => {
    const { root, repository } = await generatedGraph("generated-append", { "SPEC-0001": [], "SPEC-0002": [] });
    const stored = await repository.readTasks();
    const base = stored?.tasks[0];
    if (base === undefined) throw new Error("missing generated task");
    await appendGeneratedTask(repository, {
      ...base,
      id: "TASK-0003",
      title: "Fix the defect",
      dependencies: [],
      depends_on: [],
      filesLikelyTouched: ["src/fix.ts"],
      files: ["src/fix.ts"]
    });
    const events: Array<{ taskId: string; event: "start" | "end"; at: number }> = [];

    const run = await runParallelScheduler(root, {
      repository,
      concurrency: 2,
      executor: async (task) => {
        events.push({ taskId: task.id, event: "start", at: Date.now() });
        await delay(100);
        events.push({ taskId: task.id, event: "end", at: Date.now() });
      }
    });

    expect((await repository.readTasks())?.dependenciesDeclared).toBe(true);
    expect(eventTime(events, "TASK-0002", "start")).toBeLessThan(eventTime(events, "TASK-0001", "end"));
    expect(run.results.map((result) => result.status)).toEqual(["completed", "completed", "completed"]);
  });
});

interface GeneratedGraph {
  root: string;
  repository: ArtifactRepository;
}

async function generatedGraph(name: string, dependencies: Record<string, string[]>): Promise<GeneratedGraph> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  await repository.writeState({
    ...createInitialState(name, now),
    phase: "PLAN_CONFIRMED",
    project: { name, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: "detected" },
    approvals: { specsApproved: true, planApproved: true, dependenciesApproved: [], records: [] },
    artifactCounters: { spec: 2, question: 0, decision: 0, plan: 1 }
  });
  await repository.writeSpec({ frontmatter: spec("SPEC-0001", "Alpha feature"), body: "# Alpha feature\n" });
  await repository.writeSpec({ frontmatter: spec("SPEC-0002", "Beta feature"), body: "# Beta feature\n" });
  await hf_write_plan({ targetDir: root, taskDependencies: dependencies });
  await hf_write_tasks({ targetDir: root });
  return { root, repository };
}

function spec(id: "SPEC-0001" | "SPEC-0002", title: string): SpecFrontmatter {
  return { id, title, type: "feature", status: "confirmed", source: "prd.md#requirements", related_questions: [], related_decisions: [], acceptance_criteria: [`${title} works.`], edge_cases: [] };
}

function eventTime(events: Array<{ taskId: string; event: "start" | "end"; at: number }>, taskId: string, event: "start" | "end"): number {
  const found = events.find((entry) => entry.taskId === taskId && entry.event === event);
  if (found === undefined) throw new Error(`missing ${event} event for ${taskId}`);
  return found.at;
}

async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}
