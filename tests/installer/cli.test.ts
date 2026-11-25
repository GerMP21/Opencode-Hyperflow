import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { runExportCli } from "../../src/cli/commands/export.js";
import { runInitCli } from "../../src/cli/commands/init.js";
import { runStatusCli } from "../../src/cli/commands/status.js";
import { installHyperflow } from "../../src/installer/install.js";
import { provideResolvablePackage } from "../helpers/package-fixture.js";

const tempRoots: string[] = [];

async function tempDirectory(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  tempRoots.push(root);
  return root;
}

async function tempProject(name = "project"): Promise<string> {
  const root = await tempDirectory(`hyperflow-cli-${name}-`);
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "fixture", devDependencies: { typescript: "^5.0.0" } }, null, 2), "utf8");
  await provideResolvablePackage(root);
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("init command", () => {
  it("creates state, artifact folders and gates, and detects the stack", async () => {
    const root = await tempProject("init");

    const result = await runInitCli({ target: root });

    expect(result.alreadyInitialized).toBe(false);
    expect(result.stack.status).toBe("detected");
    expect(result.stack.languages).toContain("TypeScript");
    expect(result.createdDirectories.length).toBeGreaterThan(0);
    await expect(stat(join(root, ".hyperflow", "architecture"))).resolves.toMatchObject({});
    await expect(stat(join(root, ".hyperflow", "contracts"))).resolves.toMatchObject({});
    await expect(stat(join(root, ".hyperflow", "ci"))).resolves.toMatchObject({});
    await expect(stat(join(root, ".hyperflow", "quality-gates.json"))).resolves.toMatchObject({});
    await expect(readFile(join(root, ".hyperflow", "handoff.md"), "utf8")).resolves.toContain("STACK_SELECTED");
    const state = JSON.parse(await readFile(join(root, ".hyperflow", "state.json"), "utf8")) as { phase: string };
    expect(state.phase).toBe("STACK_SELECTED");
  });

  it("asks for the stack when none is detectable and records it as unknown", async () => {
    const root = await tempDirectory("hyperflow-cli-unidentifiable-");

    const result = await runInitCli({ target: root });

    expect(result.stack.status).toBe("unknown");
    expect(result.question).not.toBeNull();
    const state = JSON.parse(await readFile(join(root, ".hyperflow", "state.json"), "utf8")) as { phase: string; project: { stackStatus: string } };
    expect(state.phase).toBe("STACK_UNKNOWN");
    expect(state.project.stackStatus).toBe("unknown");
  });

  it("is idempotent and leaves existing state untouched on a second run", async () => {
    const root = await tempProject("init-twice");
    await runInitCli({ target: root });
    const stateBefore = await readFile(join(root, ".hyperflow", "state.json"), "utf8");

    const second = await runInitCli({ target: root });

    expect(second.alreadyInitialized).toBe(true);
    expect(second.createdDirectories).toEqual([]);
    await expect(readFile(join(root, ".hyperflow", "state.json"), "utf8")).resolves.toBe(stateBefore);
  });
});

describe("status command", () => {
  it("reports an uninstalled project and exits non-zero", async () => {
    const root = await tempDirectory("hyperflow-cli-status-missing-");

    const result = await runStatusCli({ target: root });

    expect(result.installed).toBe(false);
    expect(result.exitCode).toBe(1);
    expect(result.nextAction).toContain("install");
  });

  it("reports phase, installation health and next action", async () => {
    const root = await tempProject("status");
    await installHyperflow({ target: root });
    await runInitCli({ target: root });

    const result = await runStatusCli({ target: root });

    expect(result.installed).toBe(true);
    expect(result.phase).toBe("STACK_SELECTED");
    expect(result.installation.agents).toBe(16);
    expect(result.installation.pluginRegistered).toBe(true);
    expect(result.blockingReasons).toEqual([]);
    expect(result.exitCode).toBe(0);
    expect(result.nextAction).toContain("hf-load-prd");
  });

  it("reports blockers and exits non-zero in the blocked phase", async () => {
    const root = await tempProject("status-blocked");
    await installHyperflow({ target: root });
    await runInitCli({ target: root });
    const state = JSON.parse(await readFile(join(root, ".hyperflow", "state.json"), "utf8")) as Record<string, unknown>;
    await writeFile(join(root, ".hyperflow", "state.json"), `${JSON.stringify({ ...state, phase: "BLOCKED" }, null, 2)}\n`, "utf8");

    const result = await runStatusCli({ target: root });

    expect(result.installed).toBe(true);
    expect(result.exitCode).toBe(1);
    expect(result.blockingReasons.length).toBeGreaterThan(0);
    expect(result.nextAction).toContain("blocking");
  });
});

describe("export command", () => {
  it("writes a portable bundle without modifying the project", async () => {
    const root = await tempProject("export");
    await installHyperflow({ target: root });
    await runInitCli({ target: root });
    await writeFile(join(root, ".hyperflow", "specs", "SPEC-0001.md"), "# Spec\n", "utf8");
    const before = await snapshotTree(root);
    const output = join(await tempDirectory("hyperflow-cli-export-out-"), "bundle.json");

    const result = await runExportCli({ target: root, output });

    expect(result.ok).toBe(true);
    expect(result.outputPath).toBe(output);
    expect(result.artifacts).toContain(".hyperflow/state.json");
    expect(result.artifacts).toContain(".hyperflow/specs/SPEC-0001.md");
    const bundle = JSON.parse(await readFile(output, "utf8")) as { format: string; artifacts: Array<{ path: string; content: string }> };
    expect(bundle.format).toBe("hyperflow-export");
    expect(bundle.artifacts.find((artifact) => artifact.path === ".hyperflow/specs/SPEC-0001.md")?.content).toBe("# Spec\n");
    await expect(snapshotTree(root)).resolves.toEqual(before);
  });

  it("fails clearly and writes nothing when the state file is missing", async () => {
    const outputDirectory = await tempDirectory("hyperflow-cli-export-missing-");
    const root = await tempProject("export-missing");
    const output = join(outputDirectory, "bundle.json");

    const result = await runExportCli({ target: root, output });

    expect(result.ok).toBe(false);
    expect(result.outputPath).toBeNull();
    expect(result.missing).toContain(".hyperflow/state.json");
    expect(result.error).toContain(".hyperflow/state.json");
    await expect(stat(output)).rejects.toMatchObject({ code: "ENOENT" });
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
