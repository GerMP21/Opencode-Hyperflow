import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { runVerifyCommand } from "../../../src/workflows/commands/verify.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("hf-verify command", () => {
  it("writes quality report, review report, raw logs, and handoff", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-verify-"));
    roots.push(root);
    await cp(resolve("fixtures/mvp-workflow-project"), root, { recursive: true });
    const repository = new ArtifactRepository(root);
    const question = await repository.readQuestion("Q-0001");
    if (question !== null) {
      await repository.writeQuestion({ frontmatter: { ...question.frontmatter, status: "resolved", answer: "Resolved for the verification fixture." }, body: question.body });
    }

    const result = await runVerifyCommand({ target: root });

    expect(result.ok).toBe(true);
    expect(result.verification.report.overall).toBe("warning");
    expect(result.verification.report.gates.some((gate) => gate.status === "setup-required")).toBe(true);
    expect(Object.keys(result.verification.report.logs)).toContain("unitTestsPass");
    await expect(readFile(join(root, ".hyperflow", "quality-report.json"), "utf8")).resolves.toContain("setup-required");
    await expect(readFile(join(root, ".hyperflow", "verification", "review.md"), "utf8")).resolves.toContain("spec-compliance");
    await expect(readFile(join(root, ".hyperflow", "handoff.md"), "utf8")).resolves.toContain("## Next action");
    await expect(readFile(join(root, ".hyperflow", "verification", "unit.log"), "utf8")).resolves.toContain("$ npm test");
  }, 10_000);

  it("rolls each registered repository's gates into the primary repository", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-verify-workspace-"));
    roots.push(root);
    await cp(resolve("fixtures/mvp-workflow-project"), root, { recursive: true });
    await writeFile(join(root, ".hyperflow", "workspace.json"), JSON.stringify({
      version: 1,
      repositories: [
        { name: "root", path: ".", role: "primary", stack: null },
        { name: "ml", path: "services/ml", role: "secondary", stack: null }
      ]
    }), "utf8");
    await mkdir(join(root, "services", "ml", ".hyperflow"), { recursive: true });
    await writeFile(join(root, "services", "ml", ".hyperflow", "quality-gates.json"), JSON.stringify({ version: 1, gates: [] }), "utf8");

    const result = await runVerifyCommand({ target: root });

    expect(result.verification.workspaceGates).not.toBeNull();
    expect(result.verification.workspaceGates?.report.primaryRepository).toBe("root");
    expect(result.verification.workspaceGates?.report.repositories.map((entry) => entry.repository)).toEqual(["ml", "root"]);
    await expect(stat(join(root, ".hyperflow", "verification", "workspace-gates.json"))).resolves.toBeTruthy();
    const audit = await readFile(join(root, ".hyperflow", "audit.log"), "utf8");
    expect(audit).toContain("quality-gates.json");
    expect(audit).toContain("workspace-gates.json");
  });

  it("runs a browser suite in the repository that owns it", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-verify-browser-"));
    roots.push(root);
    await cp(resolve("fixtures/mvp-workflow-project"), root, { recursive: true });
    await writeFile(join(root, ".hyperflow", "workspace.json"), JSON.stringify({
      version: 1,
      repositories: [
        { name: "root", path: ".", role: "primary", stack: null },
        { name: "ml", path: "services/ml", role: "secondary", stack: null }
      ]
    }), "utf8");
    const testMapPath = join(root, ".hyperflow", "test-map.json");
    const testMap = JSON.parse(await readFile(testMapPath, "utf8")) as Record<string, unknown>;
    await writeFile(testMapPath, JSON.stringify({ ...testMap, browser: "node browser-run.cjs", browserFramework: "Playwright", browserRepo: "ml" }), "utf8");
    await mkdir(join(root, "services", "ml"), { recursive: true });
    await writeFile(join(root, "services", "ml", "browser-run.cjs"), "require('node:fs').writeFileSync('browser-ran.txt', '1');\n", "utf8");

    const result = await runVerifyCommand({ target: root });

    expect(result.verification.report.gates.find((gate) => gate.id === "browserE2ePasses")?.status).toBe("passed");
    expect(existsSync(join(root, "services", "ml", "browser-ran.txt"))).toBe(true);
    expect(existsSync(join(root, "browser-ran.txt"))).toBe(false);
  });

  it("fails the browser gate when the owning repository is not registered", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-verify-browser-ghost-"));
    roots.push(root);
    await cp(resolve("fixtures/mvp-workflow-project"), root, { recursive: true });
    const testMapPath = join(root, ".hyperflow", "test-map.json");
    const testMap = JSON.parse(await readFile(testMapPath, "utf8")) as Record<string, unknown>;
    await writeFile(testMapPath, JSON.stringify({ ...testMap, browser: "node browser-run.cjs", browserFramework: "Playwright", browserRepo: "ghost" }), "utf8");
    await writeFile(join(root, "browser-run.cjs"), "require('node:fs').writeFileSync('browser-ran.txt', '1');\n", "utf8");

    const result = await runVerifyCommand({ target: root });
    const gate = result.verification.report.gates.find((entry) => entry.id === "browserE2ePasses");

    expect(gate?.status).toBe("failed");
    expect(gate?.details).toContain("ghost");
    expect(gate?.details).toContain("not registered");
    expect(existsSync(join(root, "browser-ran.txt"))).toBe(false);
  });

  it("leaves a single-repository verification without a workspace roll-up", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-verify-single-"));
    roots.push(root);
    await cp(resolve("fixtures/mvp-workflow-project"), root, { recursive: true });

    const result = await runVerifyCommand({ target: root });

    expect(result.verification.workspaceGates).toBeNull();
  });
});
