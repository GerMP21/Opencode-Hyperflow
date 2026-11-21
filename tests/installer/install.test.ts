import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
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
  it("installs agents, the plugin directory and the full .hyperflow tree", async () => {
    const root = await tempProject("fresh");

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(true);

    const agents = await readdir(join(root, ".opencode", "agents"));
    expect(agents).toHaveLength(16);
    for (const agent of agents) {
      const content = await readFile(join(root, ".opencode", "agents", agent), "utf8");
      expect(content).toContain("hyperflow-managed version=1");
    }

    await expect(stat(join(root, ".opencode", "commands"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, ".opencode", "skills"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, ".opencode", "tools"))).rejects.toMatchObject({ code: "ENOENT" });

    const pluginDirectory = join(root, ".opencode", "plugins", "hyperflow");
    const manifest = await readFile(join(pluginDirectory, "package.json"), "utf8");
    expect(manifest).toContain("hyperflow-managed");
    expect(manifest).toContain("@opencode-hyperflow/plugin");
    expect(await readdir(join(pluginDirectory, "commands"))).toHaveLength(21);
    const skills = await readdir(join(pluginDirectory, "skills"), { withFileTypes: true });
    expect(skills.filter((entry) => entry.isDirectory())).toHaveLength(37);
    await expect(readFile(join(pluginDirectory, "skills", "tdd-workflow", "SKILL.md"), "utf8")).resolves.toContain("hyperflow-managed version=1");

    for (const directory of ["prd", "specs", "questions", "decisions", "plans", "architecture", "contracts", "ci", "verification", "telemetry", "scheduler", "ablation"]) {
      await expect(stat(join(root, ".hyperflow", directory))).resolves.toMatchObject({});
    }
    await expect(readFile(join(root, ".hyperflow", "state.json"), "utf8")).resolves.toContain("INITIALIZED");
    await expect(readFile(join(root, ".hyperflow", "quality-gates.json"), "utf8")).resolves.toContain("hyperflow-managed");
    await expect(readFile(join(root, ".hyperflow", "release.md"), "utf8")).resolves.toContain("# Release");
    await expect(stat(join(root, ".hyperflow", "install-recovery.json"))).rejects.toMatchObject({ code: "ENOENT" });

    const config = JSON.parse(await readFile(join(root, "opencode.json"), "utf8")) as { plugins?: string[] };
    expect(config.plugins).toEqual([".opencode/plugins/hyperflow"]);
  });

  it("is idempotent and treats identical managed files as no-ops", async () => {
    const root = await tempProject("idempotent");
    await installHyperflow({ target: root });
    const before = await snapshotTree(root);

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(true);
    expect(result.actions).toContainEqual(expect.objectContaining({ type: "skip", reason: "identical" }));
    expect(result.actions).toContainEqual(expect.objectContaining({ type: "skip", reason: "plugin-already-registered" }));
    expect(result.actions.some((action) => action.type === "create" || action.type === "overwrite" || action.type === "backup")).toBe(false);
    expect(result.conflicts).toEqual([]);
    await expect(snapshotTree(root)).resolves.toEqual(before);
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

  it("writes nothing during a dry run, and the reported plan matches execution", async () => {
    const root = await tempProject("dry-run");

    const dryRun = await installHyperflow({ target: root, dryRun: true });
    const afterDryRun = await snapshotTree(root);

    expect(dryRun.ok).toBe(true);
    expect(dryRun.actions).toContainEqual(expect.objectContaining({ type: "create-directory", reason: "missing" }));
    await expect(stat(join(root, ".opencode"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, ".hyperflow"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, "opencode.json"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(snapshotTree(root)).resolves.toEqual(afterDryRun);

    const real = await installHyperflow({ target: root });

    expect(real.ok).toBe(true);
    const planned = dryRun.actions.map((action) => `${action.type}:${action.path}`).sort();
    const executed = real.actions.map((action) => `${action.type}:${action.path}`).sort();
    expect(executed).toEqual(planned);
  });

  it("minimal mode skips optional skill content while keeping required assets", async () => {
    const root = await tempProject("minimal");

    const result = await installHyperflow({ target: root, minimal: true });

    expect(result.ok).toBe(true);
    await expect(stat(join(root, ".opencode", "plugins", "hyperflow", "skills"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readdir(join(root, ".opencode", "plugins", "hyperflow", "commands"))).toHaveLength(21);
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

async function snapshotTree(root: string): Promise<Record<string, string>> {
  const files = await listFiles(root);
  const entries = await Promise.all(files.map(async (path) => [path.slice(root.length + 1), await readFile(path, "utf8")] as const));
  return Object.fromEntries(entries.sort(([left], [right]) => left.localeCompare(right)));
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  }));
  return nested.flat();
}
