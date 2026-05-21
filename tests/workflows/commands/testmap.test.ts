import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { runTestmapCommand } from "../../../src/workflows/commands/testmap.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("hf-testmap command", () => {
  it("detects TypeScript/Vitest fixture and writes test map", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-testmap-"));
    roots.push(root);
    await cp(resolve("fixtures/mvp-workflow-project"), root, { recursive: true, filter: (source) => !source.split(/[\\/]/).includes(".opencode") });

    const result = await runTestmapCommand({ target: root });

    expect(result.ok).toBe(true);
    expect(result.tests.testMap).toMatchObject({ language: "TypeScript", framework: "Vitest", unit: "npm test" });
    expect(result.tests.testMap.commands.build).toBe("npm test");
    expect(result.kernel.phaseAfter).toBe("TEST_STRATEGY_READY");
  });
});
