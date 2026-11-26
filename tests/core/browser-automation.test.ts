import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { detectBrowserAutomation, hasBrowserStack, selectBrowserServer } from "../../src/core/browser-automation.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function project(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-browser-automation-"));
  roots.push(root);
  for (const [relative, content] of Object.entries(files)) {
    const path = join(root, relative);
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, content, "utf8");
  }
  return root;
}

describe("browser automation availability", () => {
  it("uses a configured browser server without rewriting it", () => {
    const status = selectBrowserServer([{ name: "playwright", status: { status: "connected" } }], true);

    expect(status.available).toBe(true);
    expect(status.server).toBe("playwright");
    expect(status.reason).toContain("playwright");
  });

  it("registers nothing when no browser server is configured", () => {
    const status = selectBrowserServer([{ name: "github", status: { status: "connected" } }], true);

    expect(status.available).toBe(false);
    expect(status.server).toBeNull();
    expect(status.reason).toContain("does not install");
  });

  it("does not enable a disabled server", () => {
    const status = selectBrowserServer([{ name: "playwright", status: { status: "disabled" } }], true);

    expect(status.available).toBe(false);
    expect(status.server).toBe("playwright");
    expect(status.reason).toContain("disabled");
  });

  it("reports no browser stack without consulting the host", () => {
    const status = selectBrowserServer([{ name: "playwright", status: { status: "connected" } }], false);

    expect(status.available).toBe(false);
    expect(status.reason).toContain("no browser stack");
  });

  it("detects a browser stack from the test map or the package manifest", async () => {
    const fromMap = await project({
      ".hyperflow/test-map.json": JSON.stringify({ version: 1, browser: "npm run test:e2e", browserFramework: "Playwright" })
    });
    expect(await hasBrowserStack(fromMap)).toBe(true);

    const fromPackage = await project({
      "package.json": JSON.stringify({ name: "web", devDependencies: { "@playwright/test": "1.0.0" } })
    });
    expect(await hasBrowserStack(fromPackage)).toBe(true);

    const neither = await project({ "package.json": JSON.stringify({ name: "plain" }) });
    expect(await hasBrowserStack(neither)).toBe(false);
  });

  it("reports an absent host MCP surface instead of inventing one", async () => {
    const root = await project({ ".hyperflow/test-map.json": JSON.stringify({ version: 1, browser: "npm run test:e2e" }) });

    const status = await detectBrowserAutomation(root, null);

    expect(status.supported).toBe(false);
    expect(status.available).toBe(false);
    expect(status.reason).toContain("no MCP surface");
  });

  it("reads the host servers without mutating them", async () => {
    const root = await project({ ".hyperflow/test-map.json": JSON.stringify({ version: 1, browser: "npm run test:e2e" }) });
    const calls: unknown[] = [];

    const status = await detectBrowserAutomation(root, {
      list: async (input) => {
        calls.push(input);
        return { data: [{ name: "playwright", status: { status: "connected" } }] };
      }
    });

    expect(status).toMatchObject({ supported: true, available: true, server: "playwright" });
    expect(calls).toEqual([{ location: { directory: root } }]);
  });
});
