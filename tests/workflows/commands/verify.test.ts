import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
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
});
