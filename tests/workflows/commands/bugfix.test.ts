import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState } from "../../../src/core/schemas/index.js";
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
  });
});

async function project(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-bugfix-${name}-`));
  roots.push(root);
  await mkdir(join(root, ".hyperflow", "specs"), { recursive: true });
  const repository = new ArtifactRepository(root);
  const base = createInitialState(name, now);
  await repository.writeState({ ...base, phase: "STACK_SELECTED", project: { ...base.project, root, stackStatus: "detected" } });
  return root;
}
