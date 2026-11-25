import { mkdtemp, mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState, type WorkflowPhase } from "../../src/core/schemas/index.js";
import { WorkflowKernel } from "../../src/core/workflow/index.js";
import { hf_resolve_question } from "../../src/tools/hf_resolve_question.js";
import { hf_write_atomic_spec } from "../../src/tools/prd.js";
import { runBugfixCommand } from "../../src/workflows/commands/bugfix.js";
import { runRefactorCommand } from "../../src/workflows/commands/refactor.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function project(phase: WorkflowPhase, approved: boolean): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-approval-invalidation-"));
  roots.push(root);
  await mkdir(join(root, ".hyperflow", "specs"), { recursive: true });
  const repository = new ArtifactRepository(root);
  const base = createInitialState("approval-invalidation", now);
  await repository.writeState({
    ...base,
    phase,
    project: { ...base.project, root, stackStatus: "detected" },
    approvals: { ...base.approvals, specsApproved: approved, planApproved: approved }
  });
  return root;
}

describe("project spec approval invalidation", () => {
  it("clears both approvals when a spec is written after approval", async () => {
    const root = await project("SPEC_DRAFTED", true);

    await hf_write_atomic_spec({ targetDir: root, title: "Scope added late", acceptanceCriteria: ["Works."] });

    const state = await new ArtifactRepository(root).readState();
    expect(state?.approvals.specsApproved).toBe(false);
    expect(state?.approvals.planApproved).toBe(false);
    expect(state?.artifactCounters.spec).toBe(1);
  });

  it("empirically refuses a project spec write in IMPLEMENTING", async () => {
    const root = await project("IMPLEMENTING", true);
    const before = await readdir(join(root, ".hyperflow", "specs"));

    await expect(
      hf_write_atomic_spec({ targetDir: root, title: "Late scope", acceptanceCriteria: ["Works."] })
    ).rejects.toThrow(/Cannot write a project specification in IMPLEMENTING/);

    expect(await readdir(join(root, ".hyperflow", "specs"))).toEqual(before);
  });

  it("invalidates the plan approval too, so re-approving specs is not enough", async () => {
    const root = await project("SPEC_DRAFTED", true);
    await hf_write_atomic_spec({ targetDir: root, title: "Scope added late", acceptanceCriteria: ["Works."] });
    const repository = new ArtifactRepository(root);
    const state = await repository.readState();
    if (state === null) throw new Error("missing state");
    // Re-approve only the specs, as an earlier flow might.
    await repository.writeState({ ...state, phase: "TEST_STRATEGY_READY", approvals: { ...state.approvals, specsApproved: true } });

    const check = await new WorkflowKernel(root, { repository }).check({
      command: "probe",
      targetPhase: "IMPLEMENTING",
      operations: ["read"],
      taskId: "TASK-0001"
    });

    expect(check.blockers.map((blocker) => blocker.code)).toContain("PLAN_APPROVAL_REQUIRED");
    expect(check.blockers.map((blocker) => blocker.code)).not.toContain("SPECS_APPROVAL_REQUIRED");
  });

  it("leaves the approvals alone when a change workflow writes its own spec", async () => {
    const root = await project("STACK_SELECTED", true);

    const bugfix = await runBugfixCommand({ target: root, description: "Duplicate invoices on retry." });
    expect(bugfix.ok).toBe(true);
    const afterBugfix = await new ArtifactRepository(root).readState();
    expect(afterBugfix?.approvals.specsApproved).toBe(true);
    expect(afterBugfix?.approvals.planApproved).toBe(true);

    const refactor = await runRefactorCommand({ target: root, goal: "Split the invoice renderer." });
    expect(refactor.ok).toBe(true);
    const afterRefactor = await new ArtifactRepository(root).readState();
    expect(afterRefactor?.approvals.specsApproved).toBe(true);
    expect(afterRefactor?.approvals.planApproved).toBe(true);
  });

  it("invalidates approvals when a resolved question rewrites a spec", async () => {
    const root = await project("SPEC_DRAFTED", true);
    const repository = new ArtifactRepository(root);
    await repository.writeQuestion({
      frontmatter: { id: "Q-0001", title: "Which store", status: "unresolved", blocks: [], reason: "Undecided.", answer: null, resolved_by: null },
      body: "# Which store\n"
    });
    await repository.writeSpec({
      frontmatter: {
        id: "SPEC-0001",
        title: "Persistence",
        type: "feature",
        status: "confirmed",
        source: null,
        related_questions: ["Q-0001"],
        related_decisions: [],
        acceptance_criteria: ["Data persists."],
        edge_cases: []
      },
      body: "# Persistence\n"
    });

    await hf_resolve_question({ targetDir: root, questionId: "Q-0001", answer: "PostgreSQL." });

    const state = await repository.readState();
    expect(state?.approvals.specsApproved).toBe(false);
    expect(state?.approvals.planApproved).toBe(false);
  });
});
