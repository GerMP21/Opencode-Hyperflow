import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState } from "../../../src/core/schemas/index.js";
import { WorkflowKernel } from "../../../src/core/workflow/index.js";
import { runBugfixCommand } from "../../../src/workflows/commands/bugfix.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runBugfixCommand", () => {
  it("creates the bug spec and fix task but withholds app-code edits until the regression test fails", async () => {
    const root = await project("withheld");

    const result = await runBugfixCommand({ target: root, description: "Duplicate invoices are created on retry." });

    expect(result.ok).toBe(true);
    expect(result.bugSpec.id).toBe("SPEC-BUG-0001");
    expect(result.task.specIds).toEqual(["SPEC-BUG-0001"]);
    expect(result.appCodeEditsAllowed).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toContain("REGRESSION_TEST_REQUIRED");
    const spec = await readFile(result.bugSpec.path, "utf8");
    expect(spec).toContain("Duplicate invoices");
    const evidence = JSON.parse(await readFile(result.evidencePath, "utf8")) as { observedFailing: boolean };
    expect(evidence.observedFailing).toBe(false);
    await expect(new ArtifactRepository(root).readTasks()).resolves.toMatchObject({ tasks: [expect.objectContaining({ specIds: ["SPEC-BUG-0001"] })] });

    const state = await new ArtifactRepository(root).readState();
    expect(state?.activeChange).toMatchObject({
      mode: "bugfix",
      specId: "SPEC-BUG-0001",
      taskId: result.task.id,
      precondition: { regressionTestObserved: false }
    });

    const events = await auditEvents(root);
    const started = events.findIndex((event) => event.event === "bugfix.started");
    const withheld = events.findIndex((event) => event.event === "bugfix.permission.withheld");
    expect(started).toBeGreaterThanOrEqual(0);
    expect(withheld).toBeGreaterThan(started);
  });

  it("permits app-code edits once a traceable regression test has been observed failing", async () => {
    const root = await project("allowed");

    const result = await runBugfixCommand({
      target: root,
      description: "Duplicate invoices are created on retry.",
      regressionTest: "tests/regression/SPEC-BUG-0001.test.ts",
      regressionTestFailed: true
    });

    expect(result.appCodeEditsAllowed).toBe(true);
    expect(result.blockers).toEqual([]);
    expect(result.regression.observedFailing).toBe(true);

    const state = await new ArtifactRepository(root).readState();
    expect(state?.activeChange).toMatchObject({
      mode: "bugfix",
      specId: "SPEC-BUG-0001",
      taskId: result.task.id,
      precondition: { regressionTestObserved: true }
    });

    const events = await auditEvents(root);
    expect(events.map((event) => event.event)).toContain("bugfix.permission.granted");
  });

  it("refuses an untraceable regression test and keeps the precondition unmet", async () => {
    const root = await project("untraceable");

    const result = await runBugfixCommand({
      target: root,
      description: "Duplicate invoices are created on retry.",
      regressionTest: "tests/regression/some-other-bug.test.ts",
      regressionTestFailed: true
    });

    expect(result.appCodeEditsAllowed).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toEqual([
      "REGRESSION_TEST_TRACEABILITY_MISSING",
      "REGRESSION_TEST_REQUIRED"
    ]);

    const state = await new ArtifactRepository(root).readState();
    expect(state?.activeChange?.precondition.regressionTestObserved).toBe(false);
  });

  it("counts a completed bugfix as its own metric and records the outcome", async () => {
    const root = await project("completed");
    const result = await runBugfixCommand({
      target: root,
      description: "Duplicate invoices are created on retry.",
      regressionTest: "tests/regression/SPEC-BUG-0001.test.ts",
      regressionTestFailed: true
    });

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
    const state = await repository.readState();
    expect(state?.metrics.bugfixesCompleted).toBe(1);
    expect(state?.metrics.tasksCompleted).toBe(0);
    expect(state?.activeChange).toBeUndefined();
    expect((await auditEvents(root)).map((event) => event.event)).toContain("bugfix.completed");
  });

  it("records a blocked bugfix as blocked and does not count it as completed", async () => {
    const root = await project("blocked");
    const result = await runBugfixCommand({
      target: root,
      description: "Duplicate invoices are created on retry.",
      regressionTest: "tests/regression/SPEC-BUG-0001.test.ts",
      regressionTestFailed: true
    });

    const repository = new ArtifactRepository(root);
    const before = await repository.readState();
    if (before === null) throw new Error("state missing");
    await repository.writeState({ ...before, phase: "IMPLEMENTING" });
    const blocked = await new WorkflowKernel(root, { repository }).execute({
      command: "implement.blocked",
      targetPhase: "BLOCKED",
      operations: ["edit-app-code"],
      taskId: result.task.id
    });

    expect(blocked.ok).toBe(true);
    const state = await repository.readState();
    expect(state?.metrics.bugfixesCompleted).toBeUndefined();
    expect(state?.activeChange).toBeUndefined();
    const events = (await auditEvents(root)).map((event) => event.event);
    expect(events).toContain("bugfix.blocked");
    expect(events).not.toContain("bugfix.completed");
  });
});

interface AuditEventLine {
  event: string;
  details: Record<string, unknown>;
}

async function auditEvents(root: string): Promise<AuditEventLine[]> {
  const raw = await readFile(join(root, ".hyperflow", "audit.log"), "utf8");
  return raw
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as AuditEventLine);
}

async function project(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-bugfix-${name}-`));
  roots.push(root);
  await mkdir(join(root, ".hyperflow", "specs"), { recursive: true });
  const repository = new ArtifactRepository(root);
  const base = createInitialState(name, now);
  await repository.writeState({ ...base, phase: "STACK_SELECTED", project: { ...base.project, root, stackStatus: "detected" } });
  return root;
}
