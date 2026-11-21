import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState } from "../../../src/core/schemas/index.js";
import { buildCommandRegistry } from "../../../src/plugin/command-registry.js";
import { createToolGuard } from "../../../src/plugin/hooks.js";
import { createRuntime } from "../../../src/plugin/runtime.js";
import { readActiveChangeWorkflow } from "../../../src/workflows/change-workflow.js";
import { runBugfixCommand } from "../../../src/workflows/commands/bugfix.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";
const failingTest = "const assert = require(\"node:assert/strict\");\nassert.equal(1 + 1, 3, \"SPEC-BUG-0001 reproduces\");\n";
const passingTest = "const assert = require(\"node:assert/strict\");\nassert.equal(1 + 1, 2);\n";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runBugfixCommand", () => {
  it("creates the bug spec and fix task but withholds app-code edits until the regression test fails", async () => {
    const root = await project("withheld");

    const result = await runBugfixCommand({ target: root, description: "Duplicate invoices are created on retry." });

    expect(result.ok).toBe(true);
    if (!("bugSpec" in result)) throw new Error("bugfix did not start");
    expect(result.bugSpec.id).toBe("SPEC-BUG-0001");
    expect(result.task.specIds).toEqual(["SPEC-BUG-0001"]);
    expect(result.appCodeEditsAllowed).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toContain("REGRESSION_TEST_REQUIRED");
    const spec = await readFile(result.bugSpec.path, "utf8");
    expect(spec).toContain("Duplicate invoices");
    const evidence = JSON.parse(await readFile(result.evidencePath, "utf8")) as { observedFailing: boolean };
    expect(evidence.observedFailing).toBe(false);
    await expect(new ArtifactRepository(root).readTasks()).resolves.toMatchObject({ tasks: [expect.objectContaining({ specIds: ["SPEC-BUG-0001"] })] });
    await expect(readActiveChangeWorkflow(root)).resolves.toMatchObject({ kind: "bugfix", specId: "SPEC-BUG-0001", preconditionSatisfied: false });
  });

  it("refuses a production-code edit before the regression test is observed failing, naming the missing precondition", async () => {
    const root = await project("guarded");
    await runBugfixCommand({ target: root, description: "Duplicate invoices are created on retry." });
    const guard = createToolGuard(createRuntime(root));

    const refusal = guard({ tool: "edit", input: { filePath: "src/invoices.js" } });
    await expect(refusal).rejects.toThrow(/Phase: BUGFIX/);
    await expect(guard({ tool: "edit", input: { filePath: "src/invoices.js" } })).rejects.toThrow(/Missing precondition: a regression test naming SPEC-BUG-0001 observed failing/);
    // The regression test itself must be writable, or the gate could never open.
    await expect(guard({ tool: "write", input: { filePath: "tests/regression/SPEC-BUG-0001.test.js" } })).resolves.toBeUndefined();
  });

  it("does not trust a test that passes: the reported behavior was not reproduced", async () => {
    const root = await project("not-reproduced");
    await runBugfixCommand({ target: root, description: "Duplicate invoices are created on retry." });
    await writeTest(root, "tests/regression/SPEC-BUG-0001.test.js", passingTest);

    const result = await runBugfixCommand({ target: root, bugSpecId: "SPEC-BUG-0001", regressionTest: "tests/regression/SPEC-BUG-0001.test.js", regressionCommand: "node tests/regression/SPEC-BUG-0001.test.js" });

    expect(result.appCodeEditsAllowed).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toEqual(["REGRESSION_NOT_REPRODUCED"]);
    await expect(createToolGuard(createRuntime(root))({ tool: "edit", input: { filePath: "src/invoices.js" } })).rejects.toThrow(/BUGFIX/);
  });

  it("rejects a regression test that does not name the bug spec", async () => {
    const root = await project("untraceable");
    await runBugfixCommand({ target: root, description: "Duplicate invoices are created on retry." });
    await writeTest(root, "tests/regression/invoices.test.js", failingTest);

    const result = await runBugfixCommand({ target: root, bugSpecId: "SPEC-BUG-0001", regressionTest: "tests/regression/invoices.test.js", regressionCommand: "node tests/regression/invoices.test.js" });

    expect(result.appCodeEditsAllowed).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toEqual(["REGRESSION_TEST_TRACEABILITY_MISSING"]);
  });

  it("opens the gate once a traceable regression test is observed failing, and audits start and grant in order", async () => {
    const root = await project("allowed");
    await runBugfixCommand({ target: root, description: "Duplicate invoices are created on retry." });
    await writeTest(root, "tests/regression/SPEC-BUG-0001.test.js", failingTest);

    const result = await runBugfixCommand({ target: root, bugSpecId: "SPEC-BUG-0001", regressionTest: "tests/regression/SPEC-BUG-0001.test.js", regressionCommand: "node tests/regression/SPEC-BUG-0001.test.js" });

    expect(result.appCodeEditsAllowed).toBe(true);
    expect(result.blockers).toEqual([]);
    if (!("regression" in result)) throw new Error("bugfix did not resume");
    expect(result.regression.observedFailing).toBe(true);
    expect(result.regression.observation).toMatchObject({ ok: false, exitCode: 1 });
    expect(result.task.testRefs).toContain("tests/regression/SPEC-BUG-0001.test.js");
    await expect(createToolGuard(createRuntime(root))({ tool: "edit", input: { filePath: "src/invoices.js" } })).resolves.toBeUndefined();

    const audit = (await readFile(join(root, ".hyperflow", "audit.log"), "utf8")).trim().split("\n").map((line) => (JSON.parse(line) as { event: string }).event);
    expect(audit.filter((event) => event.startsWith("bugfix."))).toEqual(["bugfix.started", "bugfix.edit-permission-granted"]);
  });

  it("ends the gate when the fix task completes", async () => {
    const root = await project("finished");
    await runBugfixCommand({ target: root, description: "Duplicate invoices are created on retry." });
    const repository = new ArtifactRepository(root);
    const tasks = await repository.readTasks();
    if (tasks === null) throw new Error("no tasks");
    await repository.writeTasks({ ...tasks, tasks: tasks.tasks.map((task) => ({ ...task, status: "completed" as const })) });

    await expect(readActiveChangeWorkflow(root)).resolves.toBeNull();
    await expect(createToolGuard(createRuntime(root))({ tool: "edit", input: { filePath: "src/invoices.js" } })).resolves.toBeUndefined();
  });

  it("resumes through the registered command with the bug spec id and the test path", async () => {
    const root = await project("registry");
    await runBugfixCommand({ target: root, description: "Duplicate invoices are created on retry." });
    const entry = buildCommandRegistry().find((candidate) => candidate.name === "hf-bugfix");
    if (entry === undefined) throw new Error("hf-bugfix is not registered");

    const result = await entry.run({ root, prompt: "SPEC-BUG-0001 tests/regression/SPEC-BUG-0001.test.js" }) as { ok: boolean; bugSpec?: { id: string }; blockers: Array<{ code: string }> };

    expect(result.bugSpec?.id).toBe("SPEC-BUG-0001");
    // No test map is configured in this fixture, so the run cannot be observed yet.
    expect(result.blockers.map((blocker) => blocker.code)).toEqual(["TEST_COMMAND_REQUIRED"]);
  });
});

async function writeTest(root: string, path: string, content: string): Promise<void> {
  await mkdir(join(root, path, ".."), { recursive: true });
  await writeFile(join(root, path), content, "utf8");
}

async function project(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-bugfix-${name}-`));
  roots.push(root);
  await mkdir(join(root, ".hyperflow", "specs"), { recursive: true });
  const repository = new ArtifactRepository(root);
  const base = createInitialState(name, now);
  await repository.writeState({ ...base, phase: "IMPLEMENTING", project: { ...base.project, root, stackStatus: "detected" } });
  return root;
}
