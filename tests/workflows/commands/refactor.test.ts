import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState } from "../../../src/core/schemas/index.js";
import { WorkflowKernel } from "../../../src/core/workflow/index.js";
import { hf_request_approval, hf_resolve_approval } from "../../../src/tools/approvals.js";
import { runRefactorCommand } from "../../../src/workflows/commands/refactor.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runRefactorCommand", () => {
  it("withholds app-code edits until characterization tests are judged sufficient and emits drift evidence", async () => {
    const root = await project("withheld");

    const result = await runRefactorCommand({ target: root, goal: "Split the billing module." });

    expect(result.ok).toBe(true);
    expect(result.refactorSpec.id).toBe("SPEC-REFACTOR-0001");
    expect(result.appCodeEditsAllowed).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toContain("CHARACTERIZATION_REQUIRED");
    const evidence = await readFile(result.evidencePath, "utf8");
    expect(evidence).toContain("Observed drift: 0");
    expect(evidence).toContain("Expected drift: 0");
    expect(evidence).toContain("Drift status: zero");
    expect(evidence).toContain("No characterization tests were supplied");
    const drift = JSON.parse(await readFile(join(root, ".hyperflow", "drift", "behavior-drift.json"), "utf8")) as { ok: boolean };
    expect(drift.ok).toBe(true);

    const state = await new ArtifactRepository(root).readState();
    expect(state?.activeChange).toMatchObject({
      mode: "refactor",
      specId: "SPEC-REFACTOR-0001",
      taskId: result.task.id,
      precondition: { characterizationSufficient: false, changesBehavior: false }
    });
  });

  it("permits app-code edits when characterization tests are judged sufficient", async () => {
    const root = await project("allowed");

    const result = await runRefactorCommand({
      target: root,
      goal: "Split the billing module.",
      characterizationTests: ["tests/billing.characterization.test.ts"],
      sufficient: true
    });

    expect(result.appCodeEditsAllowed).toBe(true);
    expect(result.blockers).toEqual([]);
    expect(result.characterizationTests).toEqual(["tests/billing.characterization.test.ts"]);
    const evidence = await readFile(result.evidencePath, "utf8");
    expect(evidence).toContain("tests/billing.characterization.test.ts");
    expect(evidence).toContain("Drift status: zero");

    const state = await new ArtifactRepository(root).readState();
    expect(state?.activeChange?.precondition.characterizationSufficient).toBe(true);
  });

  it("withholds edits when 'sufficient' is claimed with no characterization tests", async () => {
    const root = await project("claimed");

    const result = await runRefactorCommand({
      target: root,
      goal: "Split the billing module.",
      sufficient: true
    });

    expect(result.appCodeEditsAllowed).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toContain("CHARACTERIZATION_REQUIRED");
    const state = await new ArtifactRepository(root).readState();
    expect(state?.activeChange?.precondition.characterizationSufficient).toBe(false);
  });

  it("records unapproved behaviour drift, names the behaviours, and refuses completion", async () => {
    const root = await project("drift");

    const result = await runRefactorCommand({
      target: root,
      goal: "Split the billing module.",
      characterizationTests: ["tests/billing.characterization.test.ts"],
      sufficient: true,
      changedFiles: ["src/billing.ts"]
    });

    expect(result.driftStatus).toBe("unapproved");
    expect(result.appCodeEditsAllowed).toBe(false);
    expect(result.unapprovedBehaviors).toEqual(["src/billing.ts"]);
    const blocker = result.blockers.find((candidate) => candidate.code === "REFACTOR_DRIFT_UNAPPROVED");
    expect(blocker?.message).toContain("src/billing.ts");

    const evidence = await readFile(result.evidencePath, "utf8");
    expect(evidence).toContain("Drift status: unapproved");
    expect(evidence).toContain("## Unapproved behaviors");

    const repository = new ArtifactRepository(root);
    const before = await repository.readState();
    if (before === null) throw new Error("state missing");
    await repository.writeState({ ...before, phase: "IMPLEMENTING" });
    const completion = await new WorkflowKernel(root, { repository }).execute({
      command: "implement.complete",
      targetPhase: "IMPLEMENTED",
      operations: ["edit-app-code"],
      taskId: result.task.id
    });

    expect(completion.ok).toBe(false);
    expect(completion.blockers[0]?.code).toBe("REFACTOR_DRIFT_UNAPPROVED");
    expect(completion.blockers[0]?.message).toContain("src/billing.ts");
    const after = await repository.readState();
    expect(after?.metrics.refactorsCompleted).toBeUndefined();
    expect(after?.activeChange).toBeDefined();
  });

  it("reports drift as approved rather than zero once an approval names the behaviour", async () => {
    const root = await project("approved");
    const requested = await hf_request_approval({
      targetDir: root,
      kind: "refactor-behavior-change",
      resources: ["src/billing.ts"],
      reason: "the billing split intentionally changes the ledger shape"
    });
    await hf_resolve_approval({ targetDir: root, approvalId: requested.approval?.id ?? "", decision: "approved" });

    const result = await runRefactorCommand({
      target: root,
      goal: "Split the billing module.",
      characterizationTests: ["tests/billing.characterization.test.ts"],
      sufficient: true,
      changedFiles: ["src/billing.ts"]
    });

    expect(result.driftStatus).toBe("approved");
    expect(result.appCodeEditsAllowed).toBe(true);
    expect(result.blockers).toEqual([]);
    expect(result.approvedBehaviors).toEqual(["src/billing.ts"]);
    const evidence = await readFile(result.evidencePath, "utf8");
    expect(evidence).toContain("Drift status: approved");
    expect(evidence).toContain("reported as approved rather than as zero");

    const repository = new ArtifactRepository(root);
    const before = await repository.readState();
    if (before === null) throw new Error("state missing");
    await repository.writeState({ ...before, phase: "IMPLEMENTING" });
    const completion = await new WorkflowKernel(root, { repository }).execute({
      command: "implement.complete",
      targetPhase: "IMPLEMENTED",
      operations: ["edit-app-code"],
      taskId: result.task.id
    });

    expect(completion.ok).toBe(true);
    const after = await repository.readState();
    expect(after?.metrics.refactorsCompleted).toBe(1);
    expect(after?.metrics.tasksCompleted).toBe(0);
    expect(after?.activeChange).toBeUndefined();
  });
});

async function project(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-refactor-${name}-`));
  roots.push(root);
  await mkdir(join(root, ".hyperflow", "specs"), { recursive: true });
  const repository = new ArtifactRepository(root);
  const base = createInitialState(name, now);
  await repository.writeState({ ...base, phase: "STACK_SELECTED", project: { ...base.project, root, stackStatus: "detected" } });
  return root;
}
