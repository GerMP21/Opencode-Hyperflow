import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState, type SpecFrontmatter } from "../../../src/core/schemas/index.js";
import { runPlanCommand } from "../../../src/workflows/commands/plan.js";
import { runReplanCommand } from "../../../src/workflows/commands/replan.js";
import { hf_plan_history } from "../../../src/tools/planning.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("replan version chain", () => {
  it("links the new version to its predecessor, preserves the old body, and writes a comparison", async () => {
    const root = await confirmedProject("replan-chain");
    await runPlanCommand({ target: root, approve: true });
    const planPath = join(root, ".hyperflow", "plans", "PLAN-0001.md");
    const before = await readFile(planPath, "utf8");
    const beforeBody = bodyOf(before);

    const result = await runReplanCommand({ target: root, feedback: "Prefer PostgreSQL and Redis.", approve: true });

    expect(result.ok).toBe(true);
    expect(result.previousPlanId).toBe("PLAN-0001");
    expect(result.plan.id).toBe("PLAN-0002");
    expect(result.comparison?.previousPlanId).toBe("PLAN-0001");
    expect(result.comparison?.planId).toBe("PLAN-0002");

    const successor = await readFile(join(root, ".hyperflow", "plans", "PLAN-0002.md"), "utf8");
    expect(successor).toContain('supersedes: "PLAN-0001"');

    const after = await readFile(planPath, "utf8");
    expect(after).toContain('status: "superseded"');
    expect(bodyOf(after)).toBe(beforeBody);

    const comparison = await readFile(join(root, ".hyperflow", "plans", "PLAN-0002-comparison.md"), "utf8");
    expect(comparison).toContain("PLAN-0001 → PLAN-0002");
    for (const heading of ["## Changed Assumptions", "## Risk Delta", "## Spec Coverage Delta", "## Task Graph Impact", "## Migration Steps"]) {
      expect(comparison).toContain(heading);
    }

    const history = await hf_plan_history({ targetDir: root });
    expect(history.map((entry) => entry.id)).toEqual(["PLAN-0002", "PLAN-0001"]);
    expect(history[0]).toMatchObject({ id: "PLAN-0002", version: 2, supersedes: "PLAN-0001", status: "active" });
    expect(history[1]).toMatchObject({ id: "PLAN-0001", version: 1, supersedes: null, status: "superseded" });
  });
});

function bodyOf(markdown: string): string {
  const end = markdown.indexOf("\n---\n", 4);
  return end === -1 ? markdown : markdown.slice(end + 5);
}

async function confirmedProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  await repository.writeState({
    ...createInitialState(name, now),
    phase: "SPEC_CONFIRMED",
    project: { name, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: "detected" },
    approvals: { specsApproved: true, planApproved: false, dependenciesApproved: [], records: [] },
    artifactCounters: { spec: 1, question: 0, decision: 0, plan: 0 }
  });
  const spec: SpecFrontmatter = { id: "SPEC-0001", title: "Create tasks", type: "feature", status: "confirmed", source: "prd.md#requirements", related_questions: [], related_decisions: [], acceptance_criteria: ["Tasks are created."], edge_cases: [] };
  await repository.writeSpec({ frontmatter: spec, body: "# Create tasks\n" });
  return root;
}
