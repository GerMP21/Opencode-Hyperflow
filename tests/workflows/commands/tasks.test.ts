import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState, type SpecFrontmatter } from "../../../src/core/schemas/index.js";
import { runTasksCommand } from "../../../src/workflows/commands/tasks.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("hf-tasks command", () => {
  it("writes tasks.json and advances to TASKS_READY", async () => {
    const root = await confirmedProject("tasks-command");

    const result = await runTasksCommand({ target: root });

    expect(result.ok).toBe(true);
    expect(result.tasks.tasks[0]).toMatchObject({ id: "TASK-0001", specIds: ["SPEC-0001"], parallelizable: true });
    expect(result.kernel.phaseAfter).toBe("TASKS_READY");
  });
});

async function confirmedProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  await mkdir(join(root, ".hyperflow", "plans"), { recursive: true });
  const repository = new ArtifactRepository(root);
  await repository.writeState({ ...createInitialState(name, now), phase: "PLAN_CONFIRMED", activePlanId: "PLAN-0001", project: { name, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: "detected" }, approvals: { specsApproved: true, planApproved: true, dependenciesApproved: [], records: [] }, artifactCounters: { spec: 1, question: 0, decision: 0, plan: 1 }, metrics: { tasksCompleted: 0, repairLoops: 0, fuzzRuns: 0, ablationRuns: 0, planVersions: 1 } });
  const spec: SpecFrontmatter = { id: "SPEC-0001", title: "Create tasks", type: "feature", status: "confirmed", source: "prd.md#requirements", related_questions: [], related_decisions: [], acceptance_criteria: ["Tasks are created."], edge_cases: [] };
  await repository.writeSpec({ frontmatter: spec, body: "# Create tasks\n" });
  await repository.writePlan({ frontmatter: { id: "PLAN-0001", title: "Plan", status: "active", version: 1, related_specs: ["SPEC-0001"], related_decisions: [], blocked_by: [], createdAt: now, updatedAt: now }, body: "# Plan\n" });
  return root;
}
