import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { runInitCommand } from "../../src/workflows/commands/init.js";
import { runSpecCommand } from "../../src/workflows/commands/spec.js";

const tempRoots: string[] = [];

async function tempProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-spec-${name}-`));
  tempRoots.push(root);
  await writeFile(join(root, "package.json"), JSON.stringify({ name, devDependencies: { typescript: "latest", vitest: "latest" } }), "utf8");
  await runInitCommand({ target: root, json: true });
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runSpecCommand", () => {
  it("stores a freeform snippet and converts it into atomic specs/questions/decisions", async () => {
    const root = await tempProject("freeform");

    const result = await runSpecCommand({
      target: root,
      text: "# Invite flow\n\n## Requirements\n- Admins must invite teammates by email.\n- Should invites expire after 7 days?\n\n## Decision\n- Use email magic links for invite acceptance."
    });

    expect(result.ok).toBe(true);
    expect(result.snippetPath).toContain(join(".hyperflow", "prd", "snippet-"));
    expect(result.atomization.specs.length).toBeGreaterThan(0);
    expect(result.atomization.questions.length).toBeGreaterThan(0);
    expect(result.atomization.decisions.length).toBeGreaterThan(0);
    await expect(readFile(result.snippetPath, "utf8")).resolves.toContain("Invite flow");
    await expect(readFile(join(root, ".hyperflow", "specs", "SPEC-0001.md"), "utf8")).resolves.toContain("Admins must invite teammates");
    const state = JSON.parse(await readFile(join(root, ".hyperflow", "state.json"), "utf8")) as { phase: string; artifactCounters: { spec: number; question: number; decision: number } };
    expect(state.phase).toBe("SPEC_BLOCKED");
    expect(state.artifactCounters.spec).toBe(2);
    expect(state.artifactCounters.question).toBeGreaterThan(0);
    expect(state.artifactCounters.decision).toBeGreaterThan(0);
  });
});
