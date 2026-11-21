import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { createInitialState } from "../../../src/core/schemas/index.js";
import { hf_write_atomic_decision } from "../../../src/tools/prd.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("decision conflicts", () => {
  it("links an explicitly declared conflict and marks the earlier decision superseded", async () => {
    const root = await decisionProject("declared");
    const first = await hf_write_atomic_decision({ targetDir: root, title: "Database choice", decision: "Use PostgreSQL." });
    const repository = new ArtifactRepository(root);
    const before = await repository.readDecision(first.id);
    if (before === null) throw new Error("missing first decision");

    const second = await hf_write_atomic_decision({
      targetDir: root,
      title: "Database choice",
      decision: "Use MySQL.",
      supersedes: [first.id]
    });

    expect(second.supersedes).toEqual([first.id]);
    expect(second.superseded).toEqual([first.id]);
    const linked = await repository.readDecision(second.id);
    expect(linked?.frontmatter.supersedes).toEqual([first.id]);
    const previous = await repository.readDecision(first.id);
    expect(previous?.frontmatter.status).toBe("superseded");
    expect(previous?.body).toBe(before.body);
  });

  it("detects a same-subject contradiction that the caller did not declare", async () => {
    const root = await decisionProject("detected");
    const first = await hf_write_atomic_decision({ targetDir: root, title: "Database choice", decision: "Use PostgreSQL." });
    const repository = new ArtifactRepository(root);

    const second = await hf_write_atomic_decision({
      targetDir: root,
      title: "Database choice",
      decision: "Do not use PostgreSQL; use SQLite."
    });

    expect(second.supersedes).toEqual([first.id]);
    expect(second.warnings.join("\n")).toMatch(/Detected conflict with DEC-0001/);
    const linked = await repository.readDecision(second.id);
    expect(linked?.frontmatter.supersedes).toEqual([first.id]);
    await expect(repository.readDecision(first.id)).resolves.toMatchObject({ frontmatter: { status: "superseded" } });
  });

  it("leaves non-conflicting decisions effective without a supersede link", async () => {
    const root = await decisionProject("coexist");
    const first = await hf_write_atomic_decision({ targetDir: root, title: "Database choice", decision: "Use PostgreSQL." });
    const second = await hf_write_atomic_decision({ targetDir: root, title: "Logging format", decision: "Use JSON logs." });
    const repository = new ArtifactRepository(root);

    expect(second.supersedes).toEqual([]);
    expect(second.superseded).toEqual([]);
    expect(second.warnings).toEqual([]);
    await expect(repository.readDecision(first.id)).resolves.toMatchObject({ frontmatter: { status: "accepted" } });
    await expect(repository.readDecision(second.id)).resolves.toMatchObject({ frontmatter: { status: "accepted", supersedes: [] } });
  });
});

async function decisionProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  await repository.writeState({
    ...createInitialState(name, now),
    phase: "PRD_ATOMIZED",
    project: { name, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: "detected" },
    approvals: { specsApproved: false, planApproved: false, dependenciesApproved: [], records: [] },
    artifactCounters: { spec: 0, question: 0, decision: 0, plan: 0 }
  });
  return root;
}
