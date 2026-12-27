import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { PartialInstallRecovery } from "../../src/installer/partial-recovery.js";

/**
 * A forced failure after the plan starts. The write mock throws for one agent,
 * so the earlier agent files are already on disk when the catch runs.
 */
const fsState = vi.hoisted(() => ({ failurePath: null as string | null }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      if (fsState.failurePath !== null && String(args[0]).endsWith(fsState.failurePath)) {
        throw new Error("simulated write failure");
      }
      return actual.writeFile(...args);
    }
  };
});

const { installHyperflow } = await import("../../src/installer/install.js");
const { provideResolvablePackage } = await import("../helpers/package-fixture.js");

const roots: string[] = [];

async function tempProject(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-install-rollback-"));
  roots.push(root);
  await writeFile(join(root, "package.json"), "{\"name\":\"fixture\"}\n", "utf8");
  await provideResolvablePackage(root);
  return root;
}

afterEach(async () => {
  fsState.failurePath = null;
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("install rollback", () => {
  it("removes the files created before a mid-run write failure", async () => {
    const root = await tempProject();
    fsState.failurePath = join(".opencode", "agents", "build-engineer.md");

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(false);
    expect(result.partial).toBeUndefined();
    expect(result.errors.join(" ")).toContain("simulated write failure");
    await expect(stat(join(root, ".opencode", "agents", "ablation-analyst.md"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, ".hyperflow", "install-recovery.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("reports a partial state when the rollback itself fails", async () => {
    const root = await tempProject();
    fsState.failurePath = join(".opencode", "agents", "build-engineer.md");
    vi.spyOn(PartialInstallRecovery.prototype, "rollback").mockRejectedValueOnce(new Error("rollback failed"));

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(false);
    expect(result.partial).toBe(true);
    expect(result.writtenPaths?.some((path) => path.includes("ablation-analyst"))).toBe(true);
    expect(result.errors.join(" ")).toContain("rollback failed");
  });
});
