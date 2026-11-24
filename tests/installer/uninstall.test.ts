import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { installHyperflow } from "../../src/installer/install.js";
import { uninstall } from "../../src/installer/uninstall.js";

const tempRoots: string[] = [];

async function tempProject(name = "project"): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-uninstall-${name}-`));
  tempRoots.push(root);
  await writeFile(join(root, "package.json"), "{\"name\":\"fixture\"}\n", "utf8");
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("uninstall", () => {
  it("removes exactly what install wrote and leaves the rest alone", async () => {
    const root = await tempProject("symmetric");
    await writeFile(join(root, "opencode.json"), "{\n  // keep this comment\n  \"theme\": \"dark\",\n  \"plugins\": [\"./plugins/other\"]\n}\n", "utf8");
    await installHyperflow({ target: root });
    await mkdir(join(root, ".opencode", "agents"), { recursive: true });
    await writeFile(join(root, ".opencode", "agents", "custom.md"), "# custom\n", "utf8");
    await writeFile(join(root, ".hyperflow", "specs", "SPEC-0001.md"), "# spec\n", "utf8");

    const result = await uninstall({ target: root });

    expect(result.ok).toBe(true);
    expect(result.configRemoved).toBe(1);
    await expect(stat(join(root, ".opencode", "plugins", "hyperflow"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(join(root, ".opencode", "agents", "custom.md"), "utf8")).resolves.toBe("# custom\n");
    await expect(readFile(join(root, ".hyperflow", "specs", "SPEC-0001.md"), "utf8")).resolves.toBe("# spec\n");
    await expect(readFile(join(root, ".hyperflow", "state.json"), "utf8")).resolves.toContain("INITIALIZED");

    const config = await readFile(join(root, "opencode.json"), "utf8");
    expect(config).toContain("// keep this comment");
    expect(config).toContain("\"theme\": \"dark\"");
    expect(config).toContain("\"./plugins/other\"");
    expect(config).not.toContain("\".opencode/plugins/hyperflow\"");
  });

  it("preserves a user-modified managed file instead of deleting it", async () => {
    const root = await tempProject("modified");
    await installHyperflow({ target: root });
    const agent = join(root, ".opencode", "agents", "ablation-analyst.md");
    await writeFile(agent, "# user rewrote this\n", "utf8");

    const result = await uninstall({ target: root });

    expect(result.preservedPaths).toContain(".opencode/agents/ablation-analyst.md");
    await expect(readFile(agent, "utf8")).resolves.toBe("# user rewrote this\n");
    const remaining = await readdir(join(root, ".opencode", "agents"));
    expect(remaining).toEqual(["ablation-analyst.md"]);
  });

  it("removes owned agent models and keeps user overrides", async () => {
    const root = await tempProject("models");
    await installHyperflow({ target: root });
    const configPath = join(root, "opencode.json");
    const config = JSON.parse(await readFile(configPath, "utf8")) as { agents: Record<string, { model: string }> };
    config.agents["build-engineer"]!.model = "opencode-go/kimi-k3.1-pro";
    await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");

    const result = await uninstall({ target: root });

    expect(result.ok, result.errors.join("; ")).toBe(true);
    const after = JSON.parse(await readFile(configPath, "utf8")) as { agents?: Record<string, { model?: string }> };
    expect(after.agents?.["build-engineer"]?.model).toBe("opencode-go/kimi-k3.1-pro");
    expect(after.agents?.["docs-librarian"]).toBeUndefined();
    await expect(stat(join(root, ".hyperflow", "agent-models.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("is a no-op on a project that has no HyperFlow files", async () => {
    const root = await tempProject("clean");
    const result = await uninstall({ target: root });

    expect(result.ok).toBe(true);
    expect(result.filesRemoved).toBe(0);
    expect(result.configRemoved).toBe(0);
  });
});
