import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { hf_ingest_prd } from "../../src/tools/prd.js";
import { runInitCommand } from "../../src/workflows/commands/init.js";
import { runLoadPrdCommand } from "../../src/workflows/commands/load-prd.js";

const tempRoots: string[] = [];

async function tempProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-prd-${name}-`));
  tempRoots.push(root);
  await writeFile(join(root, "package.json"), JSON.stringify({ name, devDependencies: { typescript: "latest", vitest: "latest" }, scripts: { test: "vitest" } }), "utf8");
  await runInitCommand({ target: root, json: true });
  return root;
}

async function tempUninitializedProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-prd-${name}-`));
  tempRoots.push(root);
  await writeFile(join(root, "package.json"), JSON.stringify({ name, devDependencies: { typescript: "latest", vitest: "latest" }, scripts: { test: "vitest" } }), "utf8");
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runLoadPrdCommand", () => {
  it("rejects load-prd before init without writing PRD artifacts", async () => {
    const root = await tempUninitializedProject("missing-state");
    const prdDir = join(root, "docs");
    await mkdir(prdDir, { recursive: true });
    const prdPath = join(prdDir, "missing-state-prd.md");
    await writeFile(prdPath, "# Missing State PRD\n", "utf8");

    const result = await runLoadPrdCommand({ target: root, path: "docs/missing-state-prd.md" });

    expect(result.ok).toBe(false);
    expect(result.command).toBe("hf-load-prd");
    expect(result.message).toContain("/hf-init");
    await expect(stat(join(root, ".hyperflow", "prd", "source.md"))).rejects.toThrow();
  });

  it("ingests a PRD, writes source/index/summary, atomizes artifacts, and preserves source mappings", async () => {
    const root = await tempProject("full");
    const prdDir = join(root, "docs");
    await mkdir(prdDir, { recursive: true });
    const prdPath = join(prdDir, "opencode_hyperflow_complete_prd.md");
    await writeFile(
      prdPath,
      [
        "# Product PRD",
        "",
        "## Requirements",
        "- Users must create projects.",
        "- Should project sharing be public or invite-only?",
        "",
        "## Technology Decision",
        "- Use PostgreSQL as the primary database.",
        "",
        "## Acceptance Criteria",
        "- Given a signed-in user, when they create a project, then it is listed.",
        ""
      ].join("\n"),
      "utf8"
    );

    const cases = [
      { label: "slash path", path: "docs/opencode_hyperflow_complete_prd.md" },
      { label: "backslash path", path: "docs\\opencode_hyperflow_complete_prd.md" },
      { label: "dot-relative path", path: "./docs/opencode_hyperflow_complete_prd.md" },
      { label: "absolute in-project path", path: prdPath }
    ] as const;

    for (const testCase of cases) {
      const result = await runLoadPrdCommand({ target: root, path: testCase.path });

      expect(result.ok, testCase.label).toBe(true);
      expect(result.ingestion.sourceRelativePath, testCase.label).toBe("docs/opencode_hyperflow_complete_prd.md");
      expect(result.ingestion.sections[0]?.source, testCase.label).toContain("docs/opencode_hyperflow_complete_prd.md#");
      expect(result.atomization.specs.length, testCase.label).toBeGreaterThan(0);
      expect(result.atomization.questions.length, testCase.label).toBeGreaterThan(0);
      expect(result.atomization.decisions.length, testCase.label).toBeGreaterThan(0);
      expect(result.atomization.validation.ok, testCase.label).toBe(true);
      await expect(readFile(join(root, ".hyperflow", "prd", "source.md"), "utf8")).resolves.toContain("Product PRD");
      await expect(readFile(join(root, ".hyperflow", "prd", "extracted-summary.md"), "utf8")).resolves.toContain("Requirements");
      const index = JSON.parse(await readFile(join(root, ".hyperflow", "prd", "index.json"), "utf8")) as { sections: Array<{ source: string; generatedArtifacts: string[] }> };
      expect(index.sections.some((section) => section.source.includes("docs/opencode_hyperflow_complete_prd.md#requirements") && section.generatedArtifacts.length > 0)).toBe(true);
      await expect(stat(join(root, ".hyperflow", "specs", "SPEC-0001.md"))).resolves.toMatchObject({});
      await expect(readFile(join(root, ".hyperflow", "questions", "Q-0001.md"), "utf8")).resolves.toContain("public or invite-only");
      await expect(readFile(join(root, ".hyperflow", "decisions", "DEC-0001.md"), "utf8")).resolves.toContain("PostgreSQL");
    }
  });

  it("rejects PRD paths outside the target repo by default", async () => {
    const root = await tempProject("traversal");
    const outside = join(root, "..", "outside-prd.md");
    await writeFile(outside, "# Outside\n", "utf8");

    await expect(runLoadPrdCommand({ target: root, path: "../outside-prd.md" })).rejects.toThrow(/path traversal policy/i);
  });

  it("rejects an absolute external PRD path when external paths are disabled", async () => {
    const root = await tempProject("external");
    const outside = join(root, "..", "outside-prd.md");
    await writeFile(outside, "# Outside\n", "utf8");

    await expect(hf_ingest_prd({ targetDir: root, prdPath: outside, allowExternalPrd: false })).rejects.toThrow(/path traversal policy/i);
  });
});
