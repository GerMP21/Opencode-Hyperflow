import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState, CURRENT_SCHEMA_VERSION, type SpecFrontmatter, type Task } from "../../src/core/schemas/index.js";
import { hf_compact_context, hf_next_task, hf_validate_tasks, hf_write_tasks } from "../../src/tools/index.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("task tools", () => {
  it("generates a valid task DAG with spec mappings and expected tests", async () => {
    const root = await projectWithPlan("task-dag");

    const result = await hf_write_tasks({ targetDir: root });

    expect(result.ok).toBe(true);
    expect(result.tasks.map((task) => task.id)).toEqual(["TASK-0001", "TASK-0002"]);
    expect(result.tasks[0]).toMatchObject({ specIds: ["SPEC-0001"], dependencies: [], expectedTests: expect.arrayContaining([expect.stringContaining("unit")]), parallelizable: true, status: "pending" });
    expect(result.validation).toMatchObject({ ok: true, errors: [] });
  });

  it("rejects orphan implementation tasks with no spec or decision links", () => {
    const orphan = task({ specIds: [], decisionIds: [], related_specs: [], related_decisions: [] });

    const validation = hf_validate_tasks({ version: CURRENT_SCHEMA_VERSION, tasks: [orphan], blocked: [], completed: [] }, ["SPEC-0001"]);

    expect(validation.ok).toBe(false);
    expect(validation.errors.join("\n")).toContain("implementation tasks must link");
  });

  it("selects the next task by dependency readiness and priority", async () => {
    const root = await projectWithPlan("next-task");
    const repository = new ArtifactRepository(root);
    const setup = task({ id: "TASK-0001", title: "Setup", priority: "medium", dependencies: [], depends_on: [] });
    const blocked = task({ id: "TASK-0002", title: "Blocked", priority: "high", dependencies: ["TASK-0001"], depends_on: ["TASK-0001"] });
    const ready = task({ id: "TASK-0003", title: "Ready high", priority: "high", dependencies: [], depends_on: [] });
    await repository.writeTasks({ version: CURRENT_SCHEMA_VERSION, tasks: [setup, blocked, ready], blocked: [], completed: [] });

    const result = await hf_next_task({ targetDir: root });

    expect(result.task?.id).toBe("TASK-0003");
    expect(result.blocked.map((candidate) => candidate.id)).toEqual(["TASK-0002"]);
  });

  it("names the files the detected stack uses, not a fixed TypeScript layout", async () => {
    const python = await projectWithPlan("python-task-files");
    await writeFile(join(python, "pyproject.toml"), "[project]\nname = \"python-fixture\"\ndependencies = [\"pytest\"]\n", "utf8");

    const pythonTasks = await hf_write_tasks({ targetDir: python });

    for (const generated of pythonTasks.tasks) {
      expect(generated.filesLikelyTouched.every((file) => file.endsWith(".py"))).toBe(true);
      expect(generated.filesLikelyTouched.some((file) => file.endsWith(".ts"))).toBe(false);
    }

    const typescript = await projectWithPlan("typescript-task-files");
    const typescriptTasks = await hf_write_tasks({ targetDir: typescript });
    expect(typescriptTasks.tasks.every((generated) => generated.filesLikelyTouched.every((file) => file.endsWith(".ts")))).toBe(true);
  });

  it("compacts context by excluding logs, unrelated specs, and completed tasks", async () => {
    const root = await projectWithPlan("compact-context");
    const repository = new ArtifactRepository(root);
    await hf_write_tasks({ targetDir: root });
    const tasks = await repository.readTasks();
    if (tasks === null) throw new Error("tasks missing");
    await repository.writeTasks({ ...tasks, completed: ["TASK-0002"], tasks: tasks.tasks.map((candidate) => candidate.id === "TASK-0002" ? { ...candidate, status: "completed" } : candidate) });
    await writeFile(join(root, ".hyperflow", "audit.log"), "raw log\n");

    const context = await hf_compact_context({ targetDir: root, taskId: "TASK-0001" });

    expect(context.includes).toContain(".hyperflow/specs/SPEC-0001.md");
    expect(context.includes).not.toContain(".hyperflow/specs/SPEC-0002.md");
    expect(context.excludes).toContain(".hyperflow/audit.log");
    expect(context.artifacts.find((artifact) => artifact.path === ".hyperflow/tasks.json")?.content).not.toContain("TASK-0002");
  });
});

async function projectWithPlan(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  await mkdir(join(root, ".hyperflow", "plans"), { recursive: true });
  const repository = new ArtifactRepository(root);
  await repository.writeState({
    ...createInitialState(name, now),
    phase: "PLAN_CONFIRMED",
    activePlanId: "PLAN-0001",
    project: { name, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: "detected" },
    approvals: { specsApproved: true, planApproved: true, dependenciesApproved: [], records: [] },
    artifactCounters: { spec: 2, question: 0, decision: 0, plan: 1 },
    metrics: { tasksCompleted: 0, repairLoops: 0, fuzzRuns: 0, ablationRuns: 0, planVersions: 1 }
  });
  await repository.writeSpec({ frontmatter: spec("SPEC-0001", "Create task DAG"), body: "# Create task DAG\n\nGenerate implementation tasks." });
  await repository.writeSpec({ frontmatter: spec("SPEC-0002", "Select next task"), body: "# Select next task\n\nChoose an unblocked task." });
  await repository.writePlan({ frontmatter: { id: "PLAN-0001", title: "Plan", status: "active", version: 1, related_specs: ["SPEC-0001", "SPEC-0002"], related_decisions: [], blocked_by: [], createdAt: now, updatedAt: now }, body: "# Plan\n\n## Spec Coverage\n\n- SPEC-0001: TASK-0001\n- SPEC-0002: TASK-0002\n" });
  return root;
}

function spec(id: "SPEC-0001" | "SPEC-0002", title: string): SpecFrontmatter {
  return { id, title, type: "feature", status: "confirmed", source: "prd.md#requirements", related_questions: [], related_decisions: [], acceptance_criteria: [`${title} works.`], edge_cases: [] };
}

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "TASK-0001",
    title: "Implement feature",
    description: "Implement feature.",
    type: "implementation",
    priority: "medium",
    status: "pending",
    planId: "PLAN-0001",
    specIds: ["SPEC-0001"],
    decisionIds: [],
    dependencies: [],
    expectedTests: ["unit: feature"],
    risk: "low",
    parallelizable: true,
    acceptanceCriteria: ["Feature works."],
    filesLikelyTouched: ["src/feature.ts"],
    related_specs: ["SPEC-0001"],
    related_decisions: [],
    depends_on: [],
    blocked_by: [],
    files: ["src/feature.ts"],
    testRefs: ["unit: feature"],
    ...overrides
  };
}
