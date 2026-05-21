import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { installHyperflow } from "../../src/installer/install.js";

const tempRoots: string[] = [];

async function tempProject(name = "project"): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-install-${name}-`));
  tempRoots.push(root);
  await writeFile(join(root, "package.json"), "{\"name\":\"fixture\"}\n", "utf8");
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("installHyperflow", () => {
  it("creates OpenCode directories, template stubs, and HyperFlow state", async () => {
    const root = await tempProject("empty");

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(true);
    await expect(stat(join(root, ".opencode", "agents"))).resolves.toMatchObject({});
    await expect(stat(join(root, ".opencode", "commands"))).resolves.toMatchObject({});
    await expect(stat(join(root, ".opencode", "skills"))).resolves.toMatchObject({});
    await expect(stat(join(root, ".opencode", "tools"))).resolves.toMatchObject({});
    await expect(stat(join(root, ".opencode", "plugins"))).resolves.toMatchObject({});
    await expect(readFile(join(root, ".opencode", "agents", "ablation-analyst.md"), "utf8")).resolves.toContain("hyperflow-managed version=1");
    await expect(readFile(join(root, ".opencode", "commands", "hf-init.md"), "utf8")).resolves.toContain("hyperflow-managed version=1");
    await expect(readFile(join(root, ".opencode", "skills", "aat-test-writer", "SKILL.md"), "utf8")).resolves.toContain("hyperflow-managed version=1");
    await expect(readFile(join(root, ".opencode", "tools", "hf_write_tasks.ts"), "utf8")).resolves.toContain("hyperflow-managed version=1");
    await expect(readFile(join(root, ".opencode", "plugins", "hyperflow-checkpoints.ts"), "utf8")).resolves.toContain("hyperflow-managed version=1");
    await expect(readFile(join(root, ".hyperflow", "state.json"), "utf8")).resolves.toContain("INITIALIZED");
    await expect(stat(join(root, ".hyperflow", "install-recovery.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("is idempotent and treats identical managed files as no-ops", async () => {
    const root = await tempProject("idempotent");
    await installHyperflow({ target: root });

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(true);
    expect(result.actions).toContainEqual(expect.objectContaining({ type: "skip", reason: "identical" }));
    expect(result.conflicts).toEqual([]);
  });

  it("refuses non-identical user files by default", async () => {
    const root = await tempProject("conflict");
    await mkdir(join(root, ".opencode", "agents"), { recursive: true });
    await writeFile(join(root, ".opencode", "agents", "ablation-analyst.md"), "# user file\n", "utf8");

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(false);
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]).toMatchObject({ reason: "user-file" });
    await expect(readFile(join(root, ".opencode", "agents", "ablation-analyst.md"), "utf8")).resolves.toBe("# user file\n");
  });

  it("backs up before force-overwriting user files", async () => {
    const root = await tempProject("force");
    const userFile = join(root, ".opencode", "agents", "ablation-analyst.md");
    await mkdir(join(root, ".opencode", "agents"), { recursive: true });
    await writeFile(userFile, "# user file\n", "utf8");

    const result = await installHyperflow({ target: root, force: true });

    expect(result.ok).toBe(true);
    const backup = result.actions.find((action) => action.type === "backup" && action.path === userFile);
    expect(backup?.backupPath).toBeDefined();
    await expect(readFile(backup?.backupPath ?? "", "utf8")).resolves.toBe("# user file\n");
    await expect(readFile(userFile, "utf8")).resolves.toContain("hyperflow-managed version=1");
  });

  it("does not write files during dry-run", async () => {
    const root = await tempProject("dry-run");

    const result = await installHyperflow({ target: root, dryRun: true });

    expect(result.ok).toBe(true);
    expect(result.actions).toContainEqual(expect.objectContaining({ type: "create-directory", reason: "missing" }));
    await expect(stat(join(root, ".opencode"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, ".hyperflow"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("minimal mode skips optional assets while keeping required directories", async () => {
    const root = await tempProject("minimal");

    const result = await installHyperflow({ target: root, minimal: true });

    expect(result.ok).toBe(true);
    await expect(stat(join(root, ".opencode", "skills"))).resolves.toMatchObject({});
    await expect(stat(join(root, ".opencode", "skills", "aat-test-writer", "SKILL.md"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, ".opencode", "tools", "hf_write_tasks.ts"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, ".opencode", "plugins", "hyperflow-checkpoints.ts"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(join(root, ".opencode", "agents", "ablation-analyst.md"), "utf8")).resolves.toContain("Ablation");
  });

  it("rolls back a persisted partial install record before retrying", async () => {
    const root = await tempProject("recovery");
    const partialFile = join(root, ".opencode", "agents", "ablation-analyst.md");
    await mkdir(join(root, ".opencode", "agents"), { recursive: true });
    await mkdir(join(root, ".hyperflow"), { recursive: true });
    await writeFile(partialFile, "partial\n", "utf8");
    await writeFile(
      join(root, ".hyperflow", "install-recovery.json"),
      `${JSON.stringify({
        version: 1,
        status: "running",
        startedAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        operations: [{ type: "created-file", path: ".opencode/agents/ablation-analyst.md" }]
      }, null, 2)}\n`,
      "utf8"
    );

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(true);
    expect(result.actions).toContainEqual(expect.objectContaining({ type: "rollback", reason: "created-file" }));
    await expect(readFile(partialFile, "utf8")).resolves.toContain("hyperflow-managed version=1");
  });

  it("refuses symlinked managed directories", async () => {
    const root = await tempProject("symlink");
    const outside = await mkdtemp(join(tmpdir(), "hyperflow-install-outside-"));
    tempRoots.push(outside);
    await symlink(outside, join(root, ".opencode"), "dir");

    await expect(installHyperflow({ target: root })).rejects.toThrow("symlink");
  });
});
