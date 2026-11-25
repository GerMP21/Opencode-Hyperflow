import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const root = process.cwd();

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

/**
 * The host surface is audited for one minor at a time. The range is pinned so a
 * lockfile refresh cannot move the plugin onto an unaudited host without this
 * test failing first.
 */
describe("dependency pinning", () => {
  it("pins the host SDK to the audited minor and installs it", async () => {
    const manifest = await readJson<{ dependencies: Record<string, string> }>(join(root, "package.json"));
    expect(manifest.dependencies["@opencode/plugin"]).toBe("~2.3.2");

    const installed = await readJson<{ version: string }>(join(root, "node_modules", "@opencode", "plugin", "package.json"));
    expect(installed.version).toMatch(/^2\.3\.\d+$/);
  });

  it("requires a zod version without the constrained-collection advisory", async () => {
    const manifest = await readJson<{ dependencies: Record<string, string> }>(join(root, "package.json"));
    expect(manifest.dependencies.zod).toBe("^4.6.7");

    const installed = await readJson<{ version: string }>(join(root, "node_modules", "zod", "package.json"));
    const [major = 0, minor = 0, patch = 0] = installed.version.split(".").map((part) => Number.parseInt(part, 10));
    expect(major).toBe(4);
    expect(minor * 1000 + patch).toBeGreaterThanOrEqual(6006);
  });
});
