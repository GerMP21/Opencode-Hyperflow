import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { runTestmapCommand } from "../../../src/workflows/commands/testmap.js";

const { spawnSpy } = vi.hoisted(() => ({ spawnSpy: vi.fn() }));

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    spawn: (...args: Parameters<typeof actual.spawn>) => {
      spawnSpy(...args);
      return actual.spawn(...args);
    }
  };
});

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

  it("records a missing browser dependency without installing it", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-testmap-nobrowser-"));
    roots.push(root);
    await cp(resolve("fixtures/mvp-workflow-project"), root, { recursive: true, filter: (source) => !source.split(/[\\/]/).includes(".opencode") });
    spawnSpy.mockClear();

    const result = await runTestmapCommand({ target: root });

    expect(result.tests.testMap.browser).toBeNull();
    expect(result.tests.testMap.missingDependencies).toContain("@playwright/test");
    expect(spawnSpy).not.toHaveBeenCalled();
  });

  it("prefers an existing Playwright setup and reuses its script", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-testmap-playwright-"));
    roots.push(root);
    await cp(resolve("fixtures/mvp-workflow-project"), root, { recursive: true, filter: (source) => !source.split(/[\\/]/).includes(".opencode") });
    await writeFile(join(root, "package.json"), JSON.stringify({
      name: "browser-project",
      devDependencies: { typescript: "latest", vitest: "latest", "@playwright/test": "latest" },
      scripts: { test: "node -e \"process.exit(0)\"", "test:e2e": "playwright test" }
    }), "utf8");
    await writeFile(join(root, "playwright.config.ts"), "export default {};\n", "utf8");
    spawnSpy.mockClear();

    const result = await runTestmapCommand({ target: root });

    expect(result.tests.testMap.browser).toBe("npm run test:e2e");
    expect(result.tests.testMap.missingDependencies).not.toContain("@playwright/test");
    expect(spawnSpy).not.toHaveBeenCalled();
    const written = JSON.parse(await readFile(join(root, ".hyperflow", "test-map.json"), "utf8")) as { browser: string | null };
    expect(written.browser).toBe("npm run test:e2e");
  });
});

