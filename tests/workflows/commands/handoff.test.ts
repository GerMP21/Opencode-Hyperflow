import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState } from "../../../src/core/schemas/index.js";
import { runHandoffCommand } from "../../../src/workflows/commands/handoff.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runHandoffCommand", () => {
  it("writes the handoff summary and reaches HANDOFF_READY through the kernel", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-handoff-"));
    roots.push(root);
    const repository = new ArtifactRepository(root);
    const base = createInitialState("handoff", now);
    await repository.writeState({ ...base, phase: "SHIP_READY", project: { ...base.project, root, stackStatus: "detected" } });

    const result = await runHandoffCommand({ target: root, summary: "Ready for the next session." });

    expect(result.ok).toBe(true);
    expect(result.kernel.phaseAfter).toBe("HANDOFF_READY");
    await expect(readFile(join(root, ".hyperflow", "handoff.md"), "utf8")).resolves.toContain("Ready for the next session.");
    await expect(repository.readState()).resolves.toMatchObject({ phase: "HANDOFF_READY" });
  });
});
