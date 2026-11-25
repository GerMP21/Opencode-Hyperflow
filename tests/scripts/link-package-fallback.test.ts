import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

// The Windows runners cannot always create a directory symlink. Force the
// failure so the copy fallback is exercised instead of assumed.
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    symlink: async () => {
      throw new Error("EPERM: operation not permitted");
    }
  };
});

const { linkPackageForInstall } = await import("../../scripts/release-checks/helpers.js");

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("package linking fallback", () => {
  it("copies the manifest and build when a symlink is refused", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "hyperflow-link-source-"));
    const target = await mkdtemp(join(tmpdir(), "hyperflow-link-target-"));
    roots.push(workspace, target);
    await writeFile(join(workspace, "package.json"), JSON.stringify({ name: "opencode-hyperflow", version: "9.9.9" }), "utf8");
    await mkdir(join(workspace, "dist"), { recursive: true });
    await writeFile(join(workspace, "dist", "cli.js"), "console.log('ok');\n", "utf8");

    await linkPackageForInstall(target, workspace);

    const installed = join(target, "node_modules", "opencode-hyperflow");
    const manifest = JSON.parse(await readFile(join(installed, "package.json"), "utf8")) as { version: string };
    expect(manifest.version).toBe("9.9.9");
    await expect(readFile(join(installed, "dist", "cli.js"), "utf8")).resolves.toContain("ok");
  });
});
