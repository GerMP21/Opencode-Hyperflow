import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState, type QuestionFrontmatter, type SpecFrontmatter } from "../../src/core/schemas/index.js";
import { hf_activate_plan, hf_plan_history, hf_validate_plan, hf_write_plan } from "../../src/tools/planning.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("planning tools", () => {
  it("creates a plan with spec mappings and validates architecture, risks, and mirror activation", async () => {
    const root = await projectWithSpec("tools-valid");

    const plan = await hf_write_plan({ targetDir: root });
    const validation = await hf_validate_plan({ targetDir: root, planId: plan.id });
    const repository = new ArtifactRepository(root);
    const before = await repository.readState();
    if (before === null) throw new Error("missing state");
    await repository.writeState({ ...before, approvals: { ...before.approvals, planApproved: true } });
    const activation = await hf_activate_plan({ targetDir: root, planId: plan.id });

    expect(plan.id).toBe("PLAN-0001");
    expect(validation).toMatchObject({ ok: true, coverage: 1, unmappedSpecs: [] });
    expect(activation).toMatchObject({ ok: true, planId: "PLAN-0001", previousPlanId: null });
    await expect(readFile(join(root, ".hyperflow", "active-plan.md"), "utf8")).resolves.toContain("PLAN-0001");
    // Activation bookkeeping belongs to the tool; the workflow phase is left
    // to the kernel-issuing command layer.
    await expect(new ArtifactRepository(root).readState()).resolves.toMatchObject({ phase: "SPEC_CONFIRMED", activePlanId: "PLAN-0001" });
  });

  it("refuses activation without a recorded plan approval and never grants one", async () => {
    const root = await projectWithSpec("tools-activation-unapproved");
    const plan = await hf_write_plan({ targetDir: root });
    const repository = new ArtifactRepository(root);

    const refused = await hf_activate_plan({ targetDir: root, planId: plan.id });

    expect(refused.ok).toBe(false);
    expect(refused.reason).toContain("approval is not recorded");
    expect((await repository.readPlan(plan.id))?.frontmatter.status).toBe("draft");
    expect((await repository.readState())?.approvals.planApproved).toBe(false);

    const state = await repository.readState();
    if (state === null) throw new Error("missing state");
    await repository.writeState({ ...state, approvals: { ...state.approvals, planApproved: true } });
    const activated = await hf_activate_plan({ targetDir: root, planId: plan.id });

    expect(activated.ok).toBe(true);
    expect((await repository.readState())?.approvals.planApproved).toBe(true);
  });

  it("walks supersedes links to report the plan history newest first", async () => {
    const root = await projectWithSpec("tools-history");
    const repository = new ArtifactRepository(root);
    await repository.writePlan({
      frontmatter: { id: "PLAN-0001", title: "First", status: "superseded", version: 1, related_specs: ["SPEC-0001"], related_decisions: [], blocked_by: [], supersedes: null, createdAt: now, updatedAt: now },
      body: "# First\n"
    });
    await repository.writePlan({
      frontmatter: { id: "PLAN-0002", title: "Second", status: "active", version: 2, related_specs: ["SPEC-0001"], related_decisions: [], blocked_by: [], supersedes: "PLAN-0001", createdAt: "2026-01-02T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z" },
      body: "# Second\n"
    });
    const state = await repository.readState();
    if (state === null) throw new Error("missing state");
    await repository.writeState({ ...state, activePlanId: "PLAN-0002" });

    const history = await hf_plan_history({ targetDir: root });

    expect(history.map((entry) => entry.id)).toEqual(["PLAN-0002", "PLAN-0001"]);
    expect(history[0]).toMatchObject({ id: "PLAN-0002", version: 2, supersedes: "PLAN-0001", status: "active" });
    expect(history[1]).toMatchObject({ id: "PLAN-0001", version: 1, supersedes: null, status: "superseded" });
  });

  it("rejects validation when a spec has no task coverage", async () => {
    const root = await projectWithSpec("tools-invalid");
    const repository = new ArtifactRepository(root);
    await repository.writePlan({
      frontmatter: { id: "PLAN-0001", title: "Broken", status: "draft", version: 1, related_specs: [], related_decisions: [], blocked_by: [], createdAt: now, updatedAt: now },
      body: ["# Broken", "", "## Architecture", "", "Minimal.", "", "## Dependencies", "", "- Node", "", "## Risk Register", "", "- Drift", "", "## Test Strategy", "", "Run tests.", "", "## Spec Coverage", ""].join("\n")
    });

    const validation = await hf_validate_plan({ targetDir: root, planId: "PLAN-0001" });

    expect(validation.ok).toBe(false);
    expect(validation.unmappedSpecs).toEqual(["SPEC-0001"]);
    expect(validation.errors.join("\n")).toContain("missing task coverage");
  });

  it("blocks planning while an unknown stack has unresolved blocking questions", async () => {
    const root = await projectWithSpec("tools-blocked", true);

    await expect(hf_write_plan({ targetDir: root })).rejects.toThrow(/blocking stack questions/i);
  });

  it("leaves the declaration absent when the planner supplies none", async () => {
    const root = await projectWithTwoSpecs("tools-dependencies-absent");

    const plan = await hf_write_plan({ targetDir: root });
    const stored = await new ArtifactRepository(root).readPlan(plan.id);

    expect(stored?.frontmatter.task_dependencies).toBeUndefined();
    expect(stored?.body).toContain("No task dependency declaration");
  });

  it("records explicit independence as an empty list", async () => {
    const root = await projectWithTwoSpecs("tools-dependencies-independent");

    const plan = await hf_write_plan({ targetDir: root, taskDependencies: { "SPEC-0001": [], "SPEC-0002": [] } });
    const stored = await new ArtifactRepository(root).readPlan(plan.id);

    expect(stored?.frontmatter.task_dependencies).toEqual({ "SPEC-0001": [], "SPEC-0002": [] });
    expect(stored?.body).toContain("SPEC-0001: independent");
  });

  it("refuses a partial, unknown, or cyclic declaration before writing", async () => {
    const root = await projectWithTwoSpecs("tools-dependencies-invalid");

    await expect(hf_write_plan({ targetDir: root, taskDependencies: { "SPEC-0001": [] } })).rejects.toThrow(/missing an entry for: SPEC-0002/);
    await expect(hf_write_plan({ targetDir: root, taskDependencies: { "SPEC-0001": ["SPEC-0009"], "SPEC-0002": [] } })).rejects.toThrow(/SPEC-0009/);
    await expect(hf_write_plan({ targetDir: root, taskDependencies: { "SPEC-0001": ["SPEC-0002"], "SPEC-0002": ["SPEC-0001"] } })).rejects.toThrow(/cycle/);
    await expect(new ArtifactRepository(root).readPlan("PLAN-0001")).resolves.toBeNull();
  });

  it("reports a declared dependency on an unknown spec as a validation error", async () => {
    const root = await projectWithTwoSpecs("tools-dependencies-validation");
    const repository = new ArtifactRepository(root);
    await repository.writePlan({
      frontmatter: { id: "PLAN-0001", title: "Plan", status: "draft", version: 1, related_specs: ["SPEC-0001", "SPEC-0002"], related_decisions: [], blocked_by: [], task_dependencies: { "SPEC-0001": [], "SPEC-0002": ["SPEC-0009"] }, createdAt: now, updatedAt: now },
      body: ["# Plan", "", "## Architecture", "", "Minimal.", "", "## Dependencies", "", "- Node", "", "## Task Dependencies", "", "- SPEC-0001: independent", "", "## Risk Register", "", "- Drift", "", "## Test Strategy", "", "Run tests.", "", "## Spec Coverage", "", "- SPEC-0001", "", "- SPEC-0002", ""].join("\n")
    });

    const validation = await hf_validate_plan({ targetDir: root, planId: "PLAN-0001" });

    expect(validation.ok).toBe(false);
    expect(validation.errors.join("\n")).toContain("SPEC-0009");
  });
});

async function projectWithTwoSpecs(name: string): Promise<string> {
  const root = await projectWithSpec(name);
  const repository = new ArtifactRepository(root);
  const second: SpecFrontmatter = { id: "SPEC-0002", title: "Select tasks", type: "feature", status: "confirmed", source: "prd.md#requirements", related_questions: [], related_decisions: [], acceptance_criteria: ["Tasks are selected."], edge_cases: [] };
  await repository.writeSpec({ frontmatter: second, body: "# Select tasks\n" });
  return root;
}

async function projectWithSpec(name: string, blockingQuestion = false): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  await repository.writeState({
    ...createInitialState(name, now),
    phase: blockingQuestion ? "STACK_UNKNOWN" : "SPEC_CONFIRMED",
    project: { name, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: blockingQuestion ? "unknown" : "detected" },
    approvals: { specsApproved: !blockingQuestion, planApproved: false, dependenciesApproved: [], records: [] },
    artifactCounters: { spec: 1, question: blockingQuestion ? 1 : 0, decision: 0, plan: 0 }
  });
  const spec: SpecFrontmatter = { id: "SPEC-0001", title: "Create tasks", type: "feature", status: "confirmed", source: "prd.md#requirements", related_questions: blockingQuestion ? ["Q-0001"] : [], related_decisions: [], acceptance_criteria: ["Tasks are created."], edge_cases: [] };
  await repository.writeSpec({ frontmatter: spec, body: "# Create tasks\n" });
  if (blockingQuestion) {
    const question: QuestionFrontmatter = { id: "Q-0001", title: "Select project stack", status: "unresolved", blocks: ["SPEC-0001"], reason: "Stack unknown.", answer: null, resolved_by: null };
    await repository.writeQuestion({ frontmatter: question, body: "# Select project stack\n" });
  }
  return root;
}
