import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import {
  CURRENT_SCHEMA_VERSION,
  createInitialState,
  type DecisionFrontmatter,
  type QuestionFrontmatter,
  type SpecFrontmatter,
  type Task
} from "../../src/core/schemas/index.js";
import { buildPlanComparison, writePlanComparison } from "../../src/tools/comparison.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("plan comparison", () => {
  it("derives changed assumptions, risk, spec coverage, and task-graph impact from recorded structures", async () => {
    const root = await comparisonFixture();

    const written = await writePlanComparison({ targetDir: root, previousPlanId: "PLAN-0001", planId: "PLAN-0002" });
    const comparison = written.comparison;

    // Changed assumptions come from the plan frontmatter, not prose.
    expect(comparison.changedAssumptions.blockingQuestionsRemoved).toEqual(["Q-0001"]);
    expect(comparison.changedAssumptions.blockingQuestionsAdded).toEqual(["Q-0002"]);
    expect(comparison.changedAssumptions.decisionsRemoved).toEqual(["DEC-0001"]);
    expect(comparison.changedAssumptions.decisionsAdded).toEqual(["DEC-0002"]);

    // Spec coverage delta names the ids on each side.
    expect(comparison.specCoverageDelta.removed).toEqual(["SPEC-0002"]);
    expect(comparison.specCoverageDelta.added).toEqual(["SPEC-0003"]);
    expect(comparison.specCoverageDelta.retained).toEqual(["SPEC-0001"]);
    expect(comparison.specCoverageDelta.previousCoveredCount).toBe(2);
    expect(comparison.specCoverageDelta.currentCoveredCount).toBe(2);

    // Task graph: one added, one removed, and a dependency edge removed.
    expect(comparison.taskGraphImpact.added.map((task) => task.id)).toEqual(["TASK-0003"]);
    expect(comparison.taskGraphImpact.removed.map((task) => task.id)).toEqual(["TASK-0002"]);
    expect(comparison.taskGraphImpact.removedDependencies).toEqual(["TASK-0001->TASK-0002"]);

    // Risk delta: TASK-0001 moved from low to high.
    const changed = comparison.riskDelta.tasks.find((task) => task.id === "TASK-0001");
    expect(changed).toMatchObject({ before: "low", after: "high", change: "changed" });
    expect(comparison.riskDelta.net).toEqual({ low: -1, medium: 0, high: 1 });

    // Migration classifies completed predecessor work.
    expect(comparison.migration.steps).toEqual([
      expect.objectContaining({ taskId: "TASK-0001", classification: "valid" })
    ]);

    const markdown = await readFile(written.path, "utf8");
    expect(markdown).toContain("# Plan Comparison: PLAN-0001 → PLAN-0002");
    for (const heading of ["## Changed Assumptions", "## Risk Delta", "## Spec Coverage Delta", "## Task Graph Impact", "## Migration Steps"]) {
      expect(markdown).toContain(heading);
    }
    expect(markdown).toContain("| TASK-0001 | low | high | changed |");
    expect(markdown).toContain("- SPEC-0003");
    expect(markdown).toContain("- TASK-0001->TASK-0002");
    expect(markdown).toContain("- TASK-0003: Database constraints (SPEC-0003; risk medium)");
    expect(markdown).toContain("Net: high +1, medium 0, low -1.");
  });

  it("classifies completed predecessor work as abandoned when its specs leave the plan", async () => {
    const root = await comparisonFixture();
    const repository = new ArtifactRepository(root);
    const tasks = await repository.readTasks();
    if (tasks === null) throw new Error("missing tasks");
    await repository.writeTasks({
      ...tasks,
      tasks: tasks.tasks.map((task) => ({ ...task, status: "completed" })),
      completed: tasks.tasks.map((task) => task.id)
    });

    const comparison = await buildPlanComparison({ targetDir: root, previousPlanId: "PLAN-0001", planId: "PLAN-0002" });

    expect(comparison.migration.required).toBe(true);
    expect(comparison.migration.steps).toEqual([
      expect.objectContaining({ taskId: "TASK-0001", classification: "valid" }),
      expect.objectContaining({ taskId: "TASK-0002", classification: "abandon" })
    ]);
    expect(comparison.markdown).toContain("TASK-0002 (abandon)");
    expect(comparison.markdown).toContain("Some completed work must be redone or abandoned");
  });

  it("reports every dimension as unchanged when the recorded structures match", async () => {
    const root = await comparisonFixture();
    const repository = new ArtifactRepository(root);
    const previous = await repository.readPlan("PLAN-0001");
    if (previous === null) throw new Error("missing plan");
    // Drop the recorded task graph so both plans are compared from the plan
    // structures alone, then reword only the narrative body.
    await rm(join(root, ".hyperflow", "tasks.json"), { force: true });

    await repository.writePlan({
      frontmatter: { ...previous.frontmatter, id: "PLAN-0002", version: 2, status: "draft", supersedes: "PLAN-0001", title: "Renamed plan" },
      body: previous.body.replace("Plan", "Completely different wording")
    });

    const comparison = await buildPlanComparison({ targetDir: root, previousPlanId: "PLAN-0001", planId: "PLAN-0002" });

    expect(comparison.specCoverageDelta.added).toEqual([]);
    expect(comparison.specCoverageDelta.removed).toEqual([]);
    expect(comparison.taskGraphImpact.added).toEqual([]);
    expect(comparison.taskGraphImpact.removed).toEqual([]);
    expect(comparison.taskGraphImpact.addedDependencies).toEqual([]);
    expect(comparison.taskGraphImpact.removedDependencies).toEqual([]);
    expect(comparison.riskDelta.net).toEqual({ low: 0, medium: 0, high: 0 });
    expect(comparison.changedAssumptions.blockingQuestionsAdded).toEqual([]);
    expect(comparison.changedAssumptions.blockingQuestionsRemoved).toEqual([]);
    expect(comparison.migration.required).toBe(false);
    expect(comparison.markdown).toContain("Net: high 0, medium 0, low 0.");
  });
});

async function comparisonFixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-comparison-"));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  await repository.writeState({
    ...createInitialState("comparison", now),
    phase: "PLAN_DRAFTED",
    project: { name: "comparison", root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: "detected" },
    activePlanId: "PLAN-0001",
    approvals: { specsApproved: true, planApproved: false, dependenciesApproved: [], records: [] },
    artifactCounters: { spec: 3, question: 2, decision: 2, plan: 2 }
  });

  const specs: SpecFrontmatter[] = [
    { id: "SPEC-0001", title: "Database layer", type: "constraint", status: "confirmed", source: "prd.md#database", related_questions: [], related_decisions: [], acceptance_criteria: ["Database choices are explicit."], edge_cases: [] },
    { id: "SPEC-0002", title: "Legacy migration", type: "quality", status: "confirmed", source: "prd.md#legacy", related_questions: [], related_decisions: [], acceptance_criteria: ["Legacy data migrates."], edge_cases: [] },
    { id: "SPEC-0003", title: "Database constraints", type: "feature", status: "confirmed", source: "prd.md#constraints", related_questions: [], related_decisions: [], acceptance_criteria: ["Constraints are enforced."], edge_cases: ["Invalid rows are rejected."] }
  ];
  for (const spec of specs) await repository.writeSpec({ frontmatter: spec, body: `# ${spec.title}\n` });

  const questions: QuestionFrontmatter[] = [
    { id: "Q-0001", title: "Legacy data owner", status: "unresolved", blocks: ["SPEC-0002"], reason: "Owner unclear.", answer: null, resolved_by: null },
    { id: "Q-0002", title: "Constraint source", status: "resolved", blocks: [], reason: null, answer: "PRD", resolved_by: null }
  ];
  for (const question of questions) await repository.writeQuestion({ frontmatter: question, body: `# ${question.title}\n` });

  const decisions: DecisionFrontmatter[] = [
    { id: "DEC-0001", title: "Legacy storage", status: "accepted", context: null, decision: "Keep legacy storage.", consequences: ["Legacy code stays."], related_specs: [], resolved_questions: [], supersedes: [] },
    { id: "DEC-0002", title: "Constraint enforcement", status: "accepted", context: null, decision: "Enforce constraints in the database.", consequences: ["Database validates input."], related_specs: [], resolved_questions: [], supersedes: [] }
  ];
  for (const decision of decisions) await repository.writeDecision({ frontmatter: decision, body: `# ${decision.title}\n` });

  await repository.writePlan({
    frontmatter: {
      id: "PLAN-0001",
      title: "First plan",
      status: "active",
      version: 1,
      related_specs: ["SPEC-0001", "SPEC-0002"],
      related_decisions: ["DEC-0001"],
      blocked_by: ["Q-0001"],
      supersedes: null,
      createdAt: now,
      updatedAt: now
    },
    body: planBody(["SPEC-0001", "SPEC-0002"])
  });
  await repository.writePlan({
    frontmatter: {
      id: "PLAN-0002",
      title: "Second plan",
      status: "draft",
      version: 2,
      related_specs: ["SPEC-0001", "SPEC-0003"],
      related_decisions: ["DEC-0002"],
      blocked_by: ["Q-0002"],
      supersedes: "PLAN-0001",
      createdAt: "2026-01-02T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z"
    },
    body: planBody(["SPEC-0001", "SPEC-0003"])
  });

  await repository.writeTasks({
    version: CURRENT_SCHEMA_VERSION,
    tasks: [
      fixtureTask({ id: "TASK-0001", planId: "PLAN-0001", title: "Database layer", specIds: ["SPEC-0001"], risk: "low", dependencies: [], status: "completed" }),
      fixtureTask({ id: "TASK-0002", planId: "PLAN-0001", title: "Legacy migration", specIds: ["SPEC-0002"], risk: "medium", dependencies: ["TASK-0001"] })
    ],
    blocked: [],
    completed: ["TASK-0001"]
  });

  return root;
}

function planBody(specIds: readonly string[]): string {
  return [
    "# Plan",
    "",
    "## Spec Coverage",
    "",
    ...specIds.map((specId, index) => `- ${specId}: TASK-${String(index + 1).padStart(4, "0")} covers it.`),
    ""
  ].join("\n");
}

function fixtureTask(overrides: Partial<Task> & Pick<Task, "id" | "planId" | "title" | "specIds" | "risk" | "dependencies">): Task {
  const task: Task = {
    id: overrides.id,
    title: overrides.title,
    description: `${overrides.title}.`,
    type: "implementation",
    priority: "medium",
    status: overrides.status ?? "pending",
    planId: overrides.planId,
    specIds: overrides.specIds,
    decisionIds: [],
    dependencies: overrides.dependencies,
    expectedTests: [`unit: ${overrides.title}`],
    risk: overrides.risk,
    parallelizable: true,
    acceptanceCriteria: [`${overrides.title} works.`],
    filesLikelyTouched: ["src/feature.ts"],
    related_specs: overrides.specIds,
    related_decisions: [],
    depends_on: overrides.dependencies,
    blocked_by: [],
    files: ["src/feature.ts"],
    testRefs: [`unit: ${overrides.title}`],
    repo: null
  };
  return task;
}
