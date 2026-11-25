import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { runInitCommand } from "../../src/workflows/commands/init.js";

const tempRoots: string[] = [];

async function tempProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-workflow-init-${name}-`));
  tempRoots.push(root);
  return root;
}

async function put(root: string, relative: string, content: string): Promise<void> {
  const path = join(root, relative);
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, content, "utf8");
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runInitCommand", () => {
  it("creates HyperFlow structure, state, gates, handoff, and stack question artifacts", async () => {
    const root = await tempProject("unknown");

    const result = await runInitCommand({ target: root, json: true });

    expect(result.ok).toBe(true);
    expect(result.command).toBe("hf-init");
    expect(result.stackStatus).toBe("unknown");
    expect(result.question?.id).toBe("Q-0001");
    await expect(stat(join(root, ".hyperflow", "prd"))).resolves.toMatchObject({});
    await expect(stat(join(root, ".hyperflow", "specs"))).resolves.toMatchObject({});
    await expect(stat(join(root, ".hyperflow", "questions"))).resolves.toMatchObject({});
    await expect(stat(join(root, ".hyperflow", "decisions"))).resolves.toMatchObject({});
    await expect(stat(join(root, ".hyperflow", "plans"))).resolves.toMatchObject({});
    await expect(readFile(join(root, ".hyperflow", "state.json"), "utf8").then(JSON.parse)).resolves.toMatchObject({ phase: "STACK_UNKNOWN", project: { stackStatus: "unknown" } });
    await expect(readFile(join(root, ".hyperflow", "quality-gates.json"), "utf8").then(JSON.parse)).resolves.toMatchObject({ gates: expect.arrayContaining([expect.objectContaining({ id: "unitTestsPass", status: "pending" })]) });
    await expect(readFile(join(root, ".hyperflow", "handoff.md"), "utf8")).resolves.toContain("HyperFlow Handoff");
    await expect(readFile(join(root, ".hyperflow", "questions", "Q-0001.md"), "utf8")).resolves.toContain("Select project stack");
  });

  it("is idempotent and reuses the unknown-stack question", async () => {
    const root = await tempProject("idempotent");
    const first = await runInitCommand({ target: root, json: true });

    const second = await runInitCommand({ target: root, json: true });

    expect(first.question?.id).toBe("Q-0001");
    expect(second.question?.id).toBe("Q-0001");
    await expect(stat(join(root, ".hyperflow", "questions", "Q-0002.md"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("detects a TypeScript stack and selects stack phase", async () => {
    const root = await tempProject("typescript");
    await writeFile(join(root, "package.json"), JSON.stringify({ name: "fixture", devDependencies: { typescript: "latest", vitest: "latest" }, scripts: { test: "vitest" } }), "utf8");

    const result = await runInitCommand({ target: root, json: true });

    expect(result.stackStatus).toBe("detected");
    expect(result.question).toBeNull();
    await expect(readFile(join(root, ".hyperflow", "state.json"), "utf8").then(JSON.parse)).resolves.toMatchObject({ phase: "STACK_SELECTED", project: { languages: ["TypeScript"], stackStatus: "detected" } });
  });

  it("detects and persists the stack of every registered repository", async () => {
    const root = await tempProject("multi-stack");
    await put(root, "package.json", JSON.stringify({ name: "web", devDependencies: { typescript: "5.0.0", vitest: "1.0.0" } }));
    await put(root, "services/ml/pyproject.toml", "[project]\nname = \"ml\"\n");
    await put(root, "services/ml/main.py", "print('ok')\n");
    await put(root, ".hyperflow/workspace.json", JSON.stringify({
      version: 1,
      repositories: [
        { name: "root", path: ".", role: "primary", stack: null },
        { name: "ml", path: "services/ml", role: "secondary", stack: null }
      ]
    }));

    const result = await runInitCommand({ target: root });

    expect(result.ok).toBe(true);
    expect(result.workspaceStacks?.detected).toContain("ml");
    expect(result.workspaceStacks?.failures).toEqual([]);
    const manifest = JSON.parse(await readFile(join(root, ".hyperflow", "workspace.json"), "utf8")) as {
      repositories: Array<{ name: string; stack: { languages: string[] } | null }>;
    };
    expect(manifest.repositories.find((entry) => entry.name === "ml")?.stack?.languages).toContain("Python");
  });

  it("leaves a single-repository project without a workspace roll-up", async () => {
    const root = await tempProject("single-stack");
    await put(root, "package.json", JSON.stringify({ name: "web", devDependencies: { typescript: "5.0.0", vitest: "1.0.0" } }));

    const result = await runInitCommand({ target: root });

    expect(result.ok).toBe(true);
    expect(result.workspaceStacks).toBeNull();
  });
});
