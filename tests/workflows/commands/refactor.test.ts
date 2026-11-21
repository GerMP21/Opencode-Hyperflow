import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState } from "../../../src/core/schemas/index.js";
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
    expect(evidence).toContain("No characterization tests were supplied");
    const drift = JSON.parse(await readFile(join(root, ".hyperflow", "drift", "behavior-drift.json"), "utf8")) as { ok: boolean };
    expect(drift.ok).toBe(true);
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
