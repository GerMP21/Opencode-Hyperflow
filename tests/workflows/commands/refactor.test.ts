import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState } from "../../../src/core/schemas/index.js";
import { createToolGuard } from "../../../src/plugin/hooks.js";
import { createRuntime } from "../../../src/plugin/runtime.js";
import { runRefactorCommand } from "../../../src/workflows/commands/refactor.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";
const characterization = "tests/cart.characterization.test.js";
const greenTest = "const assert = require(\"node:assert/strict\");\nassert.equal(require(\"../src/cart.js\").total([1, 2]), 3);\n";
const redTest = "const assert = require(\"node:assert/strict\");\nassert.equal(require(\"../src/cart.js\").total([1, 2]), 4);\n";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runRefactorCommand", () => {
  it("withholds app-code edits until characterization tests are judged sufficient and emits drift evidence", async () => {
    const root = await project("withheld");

    const result = await runRefactorCommand({ target: root, goal: "Split the cart module." });

    expect(result.ok).toBe(true);
    if (!("refactorSpec" in result)) throw new Error("refactor did not start");
    expect(result.refactorSpec.id).toBe("SPEC-REFACTOR-0001");
    expect(result.appCodeEditsAllowed).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toContain("CHARACTERIZATION_REQUIRED");
    const evidence = await readFile(result.evidencePath, "utf8");
    expect(evidence).toContain("Observed drift: 0");
    expect(evidence).toContain("Expected drift: 0");
    expect(evidence).toContain("No characterization tests were supplied");
    const drift = JSON.parse(await readFile(join(root, ".hyperflow", "drift", "behavior-drift.json"), "utf8")) as { ok: boolean };
    expect(drift.ok).toBe(true);
  });

  it("refuses a production-code edit until characterization exists, naming the missing precondition", async () => {
    const root = await project("guarded");
    await runRefactorCommand({ target: root, goal: "Split the cart module." });
    const guard = createToolGuard(createRuntime(root));

    await expect(guard({ tool: "edit", input: { filePath: "src/cart.js" } })).rejects.toThrow(/Phase: REFACTOR[\s\S]*Missing precondition: characterization tests for SPEC-REFACTOR-0001/);
    await expect(guard({ tool: "write", input: { filePath: characterization } })).resolves.toBeUndefined();
  });

  it("does not accept characterization tests that do not exist", async () => {
    const root = await project("missing");
    await runRefactorCommand({ target: root, goal: "Split the cart module." });

    const result = await runRefactorCommand({ target: root, refactorSpecId: "SPEC-REFACTOR-0001", characterizationTests: [characterization], characterizationCommand: `node ${characterization}` });

    expect(result.appCodeEditsAllowed).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toEqual(["CHARACTERIZATION_MISSING"]);
  });

  it("does not accept characterization tests that fail against the unrefactored code", async () => {
    const root = await project("failing");
    await runRefactorCommand({ target: root, goal: "Split the cart module." });
    await writeProjectFile(root, characterization, redTest);

    const result = await runRefactorCommand({ target: root, refactorSpecId: "SPEC-REFACTOR-0001", characterizationTests: [characterization], characterizationCommand: `node ${characterization}` });

    expect(result.appCodeEditsAllowed).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toEqual(["CHARACTERIZATION_FAILING"]);
    await expect(createToolGuard(createRuntime(root))({ tool: "edit", input: { filePath: "src/cart.js" } })).rejects.toThrow(/REFACTOR/);
  });

  it("opens the gate when characterization tests exist and pass, and records them in the drift evidence", async () => {
    const root = await project("allowed");
    await runRefactorCommand({ target: root, goal: "Split the cart module." });
    await writeProjectFile(root, characterization, greenTest);

    const result = await runRefactorCommand({ target: root, refactorSpecId: "SPEC-REFACTOR-0001", characterizationTests: [characterization], characterizationCommand: `node ${characterization}` });

    expect(result.appCodeEditsAllowed).toBe(true);
    expect(result.blockers).toEqual([]);
    if (!("characterizationTests" in result)) throw new Error("refactor did not resume");
    expect(result.characterizationTests).toEqual([characterization]);
    const evidence = await readFile(result.evidencePath, "utf8");
    expect(evidence).toContain(characterization);
    expect(evidence).toContain("Sufficient: yes");
    const json = JSON.parse(await readFile(result.evidenceJsonPath, "utf8")) as { expectedDrift: number; comparedBehaviors: string[] };
    expect(json).toMatchObject({ expectedDrift: 0, comparedBehaviors: [characterization] });
    await expect(createToolGuard(createRuntime(root))({ tool: "edit", input: { filePath: "src/cart.js" } })).resolves.toBeUndefined();

    const audit = (await readFile(join(root, ".hyperflow", "audit.log"), "utf8")).trim().split("\n").map((line) => (JSON.parse(line) as { event: string }).event);
    expect(audit.filter((event) => event.startsWith("refactor."))).toEqual(["refactor.started", "refactor.edit-permission-granted"]);
  });

  it("reports observed drift with each changed behavior", async () => {
    const root = await project("drift");

    const result = await runRefactorCommand({ target: root, goal: "Split the cart module.", changedFiles: ["src/cart.js"] });

    if (!("drift" in result)) throw new Error("refactor did not start");
    const evidence = await readFile(result.evidencePath, "utf8");
    expect(evidence).toContain("Observed drift: 1");
    expect(evidence).toContain("- src/cart.js");
  });
});

async function writeProjectFile(root: string, path: string, content: string): Promise<void> {
  await mkdir(join(root, path, ".."), { recursive: true });
  await writeFile(join(root, path), content, "utf8");
}

async function project(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-refactor-${name}-`));
  roots.push(root);
  await mkdir(join(root, ".hyperflow", "specs"), { recursive: true });
  await writeProjectFile(root, "src/cart.js", "module.exports = { total: (items) => items.reduce((sum, item) => sum + item, 0) };\n");
  const repository = new ArtifactRepository(root);
  const base = createInitialState(name, now);
  await repository.writeState({ ...base, phase: "IMPLEMENTING", project: { ...base.project, root, stackStatus: "detected" } });
  return root;
}
