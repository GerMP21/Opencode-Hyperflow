import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { installHyperflow } from "../../src/installer/install.js";
import { provideResolvablePackage, removeResolvablePackage } from "../helpers/package-fixture.js";

const tempRoots: string[] = [];

async function tempProject(name = "project"): Promise<string> {
  const root = await bareProject(name);
  await provideResolvablePackage(root);
  return root;
}

/** A project with no dependency installed, so the plugin cannot resolve it. */
async function bareProject(name = "bare"): Promise<string> {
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
      expect(content).toContain("hyperflow-managed version=2");
    }

    await expect(stat(join(root, ".opencode", "commands"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, ".opencode", "skills"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, ".opencode", "tools"))).rejects.toMatchObject({ code: "ENOENT" });

    const pluginDirectory = join(root, ".opencode", "plugins", "hyperflow");
    const manifest = await readFile(join(pluginDirectory, "package.json"), "utf8");
    expect(manifest).toContain("hyperflow-managed");
    expect(manifest).toContain("@opencode-hyperflow/plugin");
    // The plugin directory carries the manifest and the entry point the host
    // loads, and nothing else: commands and skills are packaged inside the
    // plugin, not copied into the project.
    expect((await readdir(pluginDirectory)).sort()).toEqual(["index.js", "package.json"]);
    const entry = await readFile(join(pluginDirectory, "index.js"), "utf8");
    expect(entry).toContain("hyperflow-managed version=2");
    expect(entry).toContain("opencode-hyperflow");
    await expect(stat(join(pluginDirectory, "commands"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(pluginDirectory, "skills"))).rejects.toMatchObject({ code: "ENOENT" });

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

  it("writes nothing at all when a conflict is detected", async () => {
    const root = await tempProject("conflict-atomic");
    await mkdir(join(root, ".opencode", "agents"), { recursive: true });
    await writeFile(join(root, ".opencode", "agents", "ablation-analyst.md"), "# user file\n", "utf8");
    const before = await snapshotTree(root);

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(false);
    expect(result.conflicts).toHaveLength(1);
    await expect(snapshotTree(root)).resolves.toEqual(before);
    await expect(stat(join(root, ".hyperflow"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, "opencode.json"))).rejects.toMatchObject({ code: "ENOENT" });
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
    await expect(readFile(userFile, "utf8")).resolves.toContain("hyperflow-managed version=2");
  });

  it("writes nothing during a dry run, and the reported plan matches execution", async () => {
    const root = await tempProject("dry-run");

    const dryRun = await installHyperflow({ target: root, dryRun: true });
    const afterDryRun = await snapshotTree(root);

    expect(dryRun.ok).toBe(true);
    expect(dryRun.actions).toContainEqual(expect.objectContaining({ type: "create-directory", reason: "missing" }));
    expect(Object.keys(dryRun.agentModels)).toHaveLength(16);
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

  it("minimal mode still writes every required agent and the manifest", async () => {
    const root = await tempProject("minimal");

    const result = await installHyperflow({ target: root, minimal: true });

    expect(result.ok).toBe(true);
    expect(await readdir(join(root, ".opencode", "agents"))).toHaveLength(16);
    expect((await readdir(join(root, ".opencode", "plugins", "hyperflow"))).sort()).toEqual(["index.js", "package.json"]);
    await expect(stat(join(root, ".opencode", "plugins", "hyperflow", "skills"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, ".opencode", "plugins", "hyperflow", "commands"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(join(root, ".opencode", "agents", "ablation-analyst.md"), "utf8")).resolves.toContain("Ablation");
  });

  it("produces exactly the PRD artifact directory set on a fresh install", async () => {
    const root = await tempProject("prd-tree");

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(true);
    const expectedDirectories = [
      "ablation",
      "architecture",
      "ci",
      "contracts",
      "decisions",
      "plans",
      "prd",
      "questions",
      "scheduler",
      "specs",
      "telemetry",
      "verification",
    ];
    const entries = await readdir(join(root, ".hyperflow"), { withFileTypes: true });
    expect(entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()).toEqual(expectedDirectories);

    const state = JSON.parse(await readFile(join(root, ".hyperflow", "state.json"), "utf8")) as { phase: string };
    expect(state.phase).toBe("INITIALIZED");

    for (const seeded of [
      "quality-gates.json",
      "handoff.md",
      "release.md",
      "rollback.md",
      "verification/coverage.json",
      "verification/security-review.md",
      "verification/fuzz.log",
      "telemetry/summary.json",
    ]) {
      await expect(stat(join(root, ".hyperflow", seeded)), `.hyperflow/${seeded}`).resolves.toMatchObject({});
    }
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
    await expect(readFile(partialFile, "utf8")).resolves.toContain("hyperflow-managed version=2");
  });

  it("writes preset models to the host configuration and records ownership", async () => {
    const root = await tempProject("preset-default");

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(true);
    expect(result.preset).toBe("opencode-go");
    const config = JSON.parse(await readFile(join(root, "opencode.json"), "utf8")) as {
      agents?: Record<string, { model?: string }>;
    };
    expect(config.agents?.["build-engineer"]?.model).toBe("opencode-go/deepseek-v4.1-flash#high");
    const record = JSON.parse(await readFile(join(root, ".hyperflow", "agent-models.json"), "utf8")) as {
      preset: string;
      agents: Record<string, unknown>;
    };
    expect(record.preset).toBe("opencode-go");
    expect(Object.keys(record.agents)).toHaveLength(16);
    const agent = await readFile(join(root, ".opencode", "agents", "build-engineer.md"), "utf8");
    expect(agent).not.toMatch(/^model:/m);
  });

  it("keeps an existing config model on the first install", async () => {
    const root = await tempProject("first-run-override");
    await writeFile(
      join(root, "opencode.json"),
      `${JSON.stringify({ agents: { "build-engineer": { model: "opencode-go/kimi-k3.1-pro" } } }, null, 2)}\n`,
      "utf8",
    );

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(true);
    const config = JSON.parse(await readFile(join(root, "opencode.json"), "utf8")) as {
      agents: Record<string, { model: string }>;
    };
    expect(config.agents["build-engineer"]!.model).toBe("opencode-go/kimi-k3.1-pro");
    expect(config.agents["docs-librarian"]!.model).toBe("opencode-go/minimax-m3.1-flash#low");
    const record = JSON.parse(await readFile(join(root, ".hyperflow", "agent-models.json"), "utf8")) as {
      agents: Record<string, unknown>;
    };
    expect(record.agents["build-engineer"]).toBeUndefined();
  });

  it("preserves a user override and updates owned values when the preset changes", async () => {
    const root = await tempProject("preset-switch");
    await installHyperflow({ target: root });
    const configPath = join(root, "opencode.json");
    const original = JSON.parse(await readFile(configPath, "utf8")) as { agents: Record<string, { model: string }> };
    original.agents["build-engineer"]!.model = "opencode-go/kimi-k3.1-pro";
    await writeFile(configPath, `${JSON.stringify(original, null, 2)}\n`, "utf8");

    const result = await installHyperflow({ target: root, preset: "free" });

    expect(result.ok, result.errors.join("; ")).toBe(true);
    const after = JSON.parse(await readFile(configPath, "utf8")) as { agents: Record<string, { model: string }> };
    expect(after.agents["build-engineer"]!.model).toBe("opencode-go/kimi-k3.1-pro");
    expect(after.agents["docs-librarian"]!.model).toBe("opencode-go/hy4-flash-free#none");
  });

  it("removes owned models for the none preset and keeps user overrides", async () => {
    const root = await tempProject("preset-none");
    await installHyperflow({ target: root });
    const configPath = join(root, "opencode.json");
    const original = JSON.parse(await readFile(configPath, "utf8")) as { agents: Record<string, { model: string }> };
    original.agents["build-engineer"]!.model = "opencode-go/kimi-k3.1-pro";
    await writeFile(configPath, `${JSON.stringify(original, null, 2)}\n`, "utf8");

    const result = await installHyperflow({ target: root, preset: "none" });

    expect(result.ok).toBe(true);
    const after = JSON.parse(await readFile(configPath, "utf8")) as { agents: Record<string, { model: string }> };
    expect(after.agents["build-engineer"]!.model).toBe("opencode-go/kimi-k3.1-pro");
    expect(after.agents["docs-librarian"]).toBeUndefined();
    const record = JSON.parse(await readFile(join(root, ".hyperflow", "agent-models.json"), "utf8")) as {
      preset: string;
      agents: Record<string, unknown>;
    };
    expect(record.preset).toBe("none");
    expect(record.agents).toEqual({});
  });

  it("preserves a hand-edited agent file and stages the incoming version", async () => {
    const root = await tempProject("edited-agent");
    await installHyperflow({ target: root });
    const agentPath = join(root, ".opencode", "agents", "build-engineer.md");
    const edited = `${await readFile(agentPath, "utf8")}\nProject note.\n`;
    await writeFile(agentPath, edited, "utf8");

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(true);
    expect(result.actions).toContainEqual(expect.objectContaining({
      type: "edited",
      path: ".opencode/agents/build-engineer.md",
      stagedPath: ".opencode/agents/build-engineer.md.new",
    }));
    await expect(readFile(agentPath, "utf8")).resolves.toBe(edited);
    await expect(readFile(`${agentPath}.new`, "utf8")).resolves.toContain("Build Engineer");

    const forced = await installHyperflow({ target: root, force: true });

    expect(forced.ok).toBe(true);
    await expect(readFile(agentPath, "utf8")).resolves.not.toContain("Project note.");
  });

  it("rejects an unknown preset before writing anything", async () => {
    const root = await tempProject("unknown-preset");

    const result = await installHyperflow({ target: root, preset: "nope" });

    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("Unknown preset");
    await expect(stat(join(root, ".opencode"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("refuses symlinked managed directories", async () => {
    const root = await tempProject("symlink");
    const outside = await mkdtemp(join(tmpdir(), "hyperflow-install-outside-"));
    tempRoots.push(outside);
    await symlink(outside, join(root, ".opencode"), "dir");

    await expect(installHyperflow({ target: root })).rejects.toThrow("symlink");
  });
});

describe("plugin package resolution", () => {
  it("completes when the plugin directory resolves the package", async () => {
    const root = await tempProject("resolved");

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(true);
    expect(result.packageResolved).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("fails and names the install command when the package is absent, writing nothing", async () => {
    const root = await bareProject("unresolved");

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(false);
    expect(result.packageResolved).toBe(false);
    expect(result.errors.join(" ")).toContain("npm install --save-dev opencode-hyperflow");
    expect(result.errors.join(" ")).toContain(".opencode/plugins/hyperflow");
    await expect(stat(join(root, ".opencode"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, "opencode.json"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(stat(join(root, ".hyperflow"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("reports the unresolved package in a dry run without failing or writing", async () => {
    const root = await bareProject("unresolved-dry-run");
    const before = await snapshotTree(root);

    const result = await installHyperflow({ target: root, dryRun: true });

    expect(result.ok).toBe(true);
    expect(result.packageResolved).toBe(false);
    expect(result.warnings.join(" ")).toContain("npm install --save-dev opencode-hyperflow");
    expect(await snapshotTree(root)).toEqual(before);
    await expect(stat(join(root, ".opencode"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("continues with --allow-unresolved and leaves the resolution warning", async () => {
    const root = await bareProject("allow-unresolved");

    const result = await installHyperflow({ target: root, allowUnresolved: true });

    expect(result.ok).toBe(true);
    expect(result.packageResolved).toBe(false);
    expect(result.warnings.join(" ")).toContain("--allow-unresolved");
    await expect(stat(join(root, ".opencode", "plugins", "hyperflow", "index.js"))).resolves.toMatchObject({});
  });

  it("passes once the dependency is added after an --allow-unresolved install", async () => {
    const root = await bareProject("added-later");
    expect((await installHyperflow({ target: root, allowUnresolved: true })).ok).toBe(true);

    await provideResolvablePackage(root);
    const retry = await installHyperflow({ target: root, force: true });

    expect(retry.ok).toBe(true);
    expect(retry.packageResolved).toBe(true);
  });

  it("fails a fresh install again when the dependency is removed", async () => {
    const root = await tempProject("removed-dependency");
    await removeResolvablePackage(root);

    const result = await installHyperflow({ target: root });

    expect(result.ok).toBe(false);
    expect(result.packageResolved).toBe(false);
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
