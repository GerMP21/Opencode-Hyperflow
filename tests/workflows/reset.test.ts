import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { runInitCommand } from "../../src/workflows/commands/init.js";
import { runResetCommand } from "../../src/workflows/commands/reset.js";

const tempRoots: string[] = [];

async function tempProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-workflow-reset-${name}-`));
  tempRoots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runResetCommand", () => {
  it("soft reset backs up and clears transient logs", async () => {
    const root = await tempProject("soft");
    await runInitCommand({ target: root, json: true });
    await writeFile(join(root, ".hyperflow", "audit.log"), "transient\n", "utf8");

    const result = await runResetCommand({ target: root, mode: "soft" });

    expect(result.ok).toBe(true);
    expect(result.backupPath).toBeTruthy();
    await expect(readFile(result.backupPath ?? "", "utf8")).resolves.toBe("transient\n");
    await expect(stat(join(root, ".hyperflow", "audit.log"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("task reset backs up state and clears only the current task", async () => {
    const root = await tempProject("task");
    await runInitCommand({ target: root, json: true });
    const repository = new ArtifactRepository(root);
    const state = await repository.readState();
    if (state === null) throw new Error("missing state");
    await repository.writeState({ ...state, currentTaskId: "TASK-0001" });

    const result = await runResetCommand({ target: root, mode: "task" });

    expect(result.ok).toBe(true);
    expect(result.backupPath).toBeTruthy();
    await expect(repository.readState()).resolves.toMatchObject({ currentTaskId: null });
  });

  it("full reset requires approval", async () => {
    const root = await tempProject("approval");
    await runInitCommand({ target: root, json: true });

    const result = await runResetCommand({ target: root, mode: "full" });

    expect(result.ok).toBe(false);
    expect(result.message).toContain("approval");
  });

  it("full reset backs up state and preserves user decisions", async () => {
    const root = await tempProject("full");
    await runInitCommand({ target: root, json: true });
    const repository = new ArtifactRepository(root);
    await repository.writeDecision({ frontmatter: { id: "DEC-0001", title: "Keep", status: "accepted", context: null, decision: "Preserve", consequences: ["No data loss"], related_specs: [], resolved_questions: [], supersedes: [] }, body: "# Keep\n" });

    const result = await runResetCommand({ target: root, mode: "full", approve: true });

    expect(result.ok).toBe(true);
    expect(result.backupPath).toBeTruthy();
    await expect(stat(result.backupPath ?? "")).resolves.toMatchObject({});
    await expect(readFile(join(root, ".hyperflow", "decisions", "DEC-0001.md"), "utf8")).resolves.toContain("Preserve");
    await expect(repository.readState()).resolves.toMatchObject({ phase: "INITIALIZED", currentTaskId: null, approvals: { records: [] } });
  });
});
