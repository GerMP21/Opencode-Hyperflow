import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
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

/**
 * The shared fixture is a completed project. Re-running the test map is an
 * early-stage operation, so the fixture is moved to the phase it belongs to
 * instead of relying on a permissive transition from VERIFIED.
 */
async function atTasksReady(root: string): Promise<void> {
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  if (state !== null) await repository.writeState({ ...state, phase: "TASKS_READY" });
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("hf-testmap command", () => {
  it("detects TypeScript/Vitest fixture and writes test map", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-testmap-"));
    roots.push(root);
    await cp(resolve("fixtures/mvp-workflow-project"), root, { recursive: true, filter: (source) => !source.split(/[\\/]/).includes(".opencode") });

    await atTasksReady(root);
    const result = await runTestmapCommand({ target: root });

    expect(result.ok).toBe(true);
    expect(result.tests.testMap).toMatchObject({ language: "TypeScript", framework: "Vitest", unit: "npm test" });
    expect(result.tests.testMap.commands.build).toBe("npm test");
    expect(result.tests.testMap.browserFramework).toBeNull();
    expect(result.tests.testMap.browserRepo).toBeNull();
    expect(result.kernel.phaseAfter).toBe("TEST_STRATEGY_READY");
  });

  it("attributes the browser suite to the secondary repository that declares it", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-testmap-owner-"));
    roots.push(root);
    await cp(resolve("fixtures/mvp-workflow-project"), root, { recursive: true, filter: (source) => !source.split(/[\\/]/).includes(".opencode") });
    const withBrowser = (name: string) => JSON.stringify({
      name,
      devDependencies: { typescript: "latest", vitest: "latest", "@playwright/test": "latest" },
      scripts: { test: "node -e \"process.exit(0)\"", "test:e2e": "playwright test" }
    });
    await writeFile(join(root, "package.json"), withBrowser("browser-project"), "utf8");
    await mkdir(join(root, "services", "ml"), { recursive: true });
    await writeFile(join(root, "services", "ml", "package.json"), withBrowser("ml"), "utf8");
    await writeFile(join(root, ".hyperflow", "workspace.json"), JSON.stringify({
      version: 1,
      repositories: [
        { name: "root", path: ".", role: "primary", stack: null },
        { name: "ml", path: "services/ml", role: "secondary", stack: null }
      ]
    }), "utf8");
    spawnSpy.mockClear();

    await atTasksReady(root);
    const result = await runTestmapCommand({ target: root });

    expect(result.tests.testMap.browserFramework).toBe("Playwright");
    expect(result.tests.testMap.browserRepo).toBe("ml");
  });

  it("records a missing browser dependency without installing it", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-testmap-nobrowser-"));
    roots.push(root);
    await cp(resolve("fixtures/mvp-workflow-project"), root, { recursive: true, filter: (source) => !source.split(/[\\/]/).includes(".opencode") });
    spawnSpy.mockClear();

    await atTasksReady(root);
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

    await atTasksReady(root);
    const result = await runTestmapCommand({ target: root });

    expect(result.tests.testMap.browser).toBe("npm run test:e2e");
    expect(result.tests.testMap.browserFramework).toBe("Playwright");
    expect(result.tests.testMap.browserRepo).toBeNull();
    expect(result.tests.testMap.missingDependencies).not.toContain("@playwright/test");
    expect(spawnSpy).not.toHaveBeenCalled();
    const written = JSON.parse(await readFile(join(root, ".hyperflow", "test-map.json"), "utf8")) as { browser: string | null };
    expect(written.browser).toBe("npm run test:e2e");
  });
});

