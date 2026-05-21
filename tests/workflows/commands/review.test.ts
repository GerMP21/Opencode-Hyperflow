import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { runReviewCommand } from "../../../src/workflows/commands/review.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("hf-review command", () => {
  it("writes a basic spec, test, maintainability, and security review", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-review-"));
    roots.push(root);
    await cp(resolve("fixtures/mvp-workflow-project"), root, { recursive: true, filter: (source) => !source.split(/[\\/]/).includes(".opencode") });

    const result = await runReviewCommand({ target: root });

    expect(result.ok).toBe(true);
    expect(result.findings.map((finding) => finding.area)).toEqual(["spec-compliance", "test-quality", "maintainability", "security"]);
    const report = await readFile(join(root, ".hyperflow", "verification", "review.md"), "utf8");
    expect(report).toContain("# HyperFlow Verification Review");
    expect(report).toContain("security");
  });
});
