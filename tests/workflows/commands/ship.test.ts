import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../../src/core/artifacts/index.js";
import { ApprovalKindSchema, createInitialState, type State } from "../../../src/core/schemas/index.js";
import { runShipCommand } from "../../../src/workflows/commands/ship.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("runShipCommand", () => {
  it("refuses while a required gate is failing and names the blocking gate", async () => {
    const root = await project("blocked", "VERIFIED");
    await writeReport(root, [
      { id: "unitTestsPass", name: "Unit tests pass", status: "failed", required: true, command: "npm test", lastRunAt: now, details: "2 failing tests" },
      { id: "coverageMinimum", name: "Coverage", status: "failed", required: false, command: null, lastRunAt: now, details: "below threshold" }
    ]);

    const result = await runShipCommand({ target: root });

    expect(result.ok).toBe(false);
    expect(result.blockingGates.map((gate) => gate.id)).toEqual(["unitTestsPass"]);
    expect(result.blockers.map((blocker) => blocker.code)).toEqual(["GATE_FAILED"]);
    await expect(stat(join(root, ".hyperflow", "release.md"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(new ArtifactRepository(root).readState()).resolves.toMatchObject({ phase: "VERIFIED" });
  });

  it("writes the release artifact set, ignores non-required failures, and reaches SHIP_READY", async () => {
    const root = await project("ready", "VERIFIED");
    await mkdir(join(root, ".github", "workflows"), { recursive: true });
    await writeFile(join(root, ".github", "workflows", "ci.yml"), "name: CI\n", "utf8");
    await writeReport(root, [
      { id: "unitTestsPass", name: "Unit tests pass", status: "passed", required: true, command: "npm test", lastRunAt: now, details: null },
      { id: "coverageMinimum", name: "Coverage", status: "failed", required: false, command: null, lastRunAt: now, details: "below threshold" }
    ]);

    const result = await runShipCommand({ target: root, confirmDirty: true });

    expect(result.ok).toBe(true);
    expect(result.kernel.phaseAfter).toBe("SHIP_READY");
    expect(result.blockingGates).toEqual([]);
    expect(result.warnings).toContain("coverageMinimum: failed");
    expect(result.artifacts).toEqual(expect.arrayContaining([".hyperflow/release.md", ".hyperflow/rollback.md", ".hyperflow/migration-checklist.md", ".hyperflow/observability-checklist.md", ".hyperflow/ci/github-actions.yml"]));
    await expect(readFile(join(root, ".hyperflow", "release.md"), "utf8")).resolves.toContain("approval required");
    await expect(readFile(join(root, ".hyperflow", "ci", "github-actions.yml"), "utf8")).resolves.toContain("npm test");
    expect(result.deployInstructions.length).toBeGreaterThan(0);
    // Every approval the release instructions cite is one that can actually be requested.
    const release = await readFile(join(root, ".hyperflow", "release.md"), "utf8");
    const cited = [...release.matchAll(/approval required: ([a-z-]+)/g)].map((match) => match[1]);
    expect(cited.length).toBeGreaterThanOrEqual(3);
    expect(cited.every((kind) => ApprovalKindSchema.safeParse(kind).success)).toBe(true);
    await expect(new ArtifactRepository(root).readState()).resolves.toMatchObject({ phase: "SHIP_READY" });
  });

  it("refuses an illegal entry phase without writing release artifacts", async () => {
    const root = await project("illegal", "IMPLEMENTING");

    const result = await runShipCommand({ target: root });

    expect(result.ok).toBe(false);
    expect(result.blockers.map((blocker) => blocker.code)).toEqual(["ILLEGAL_PHASE_TRANSITION"]);
    expect(result.phase).toBe("IMPLEMENTING");
    await expect(stat(join(root, ".hyperflow", "release.md"))).rejects.toMatchObject({ code: "ENOENT" });
  });
});

async function project(name: string, phase: State["phase"]): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-ship-${name}-`));
  roots.push(root);
  await writeFile(join(root, "package.json"), JSON.stringify({ name, version: "1.0.0", scripts: { test: "node -e \"process.exit(0)\"" } }), "utf8");
  const repository = new ArtifactRepository(root);
  const base = createInitialState(name, now);
  await repository.writeState({ ...base, phase, project: { ...base.project, root, languages: ["TypeScript"], packageManager: "npm", stackStatus: "detected" }, activePlanId: "PLAN-0001", approvals: { ...base.approvals, specsApproved: true, planApproved: true } });
  await repository.writeTestMap({ version: 1, language: "TypeScript", framework: "Vitest", packageManager: "npm", unit: "npm test", integration: null, bdd: null, property: null, fuzz: null, coverage: null, lint: null, typecheck: null, commands: {}, missingDependencies: [] });
  return root;
}

async function writeReport(root: string, gates: unknown[]): Promise<void> {
  await mkdir(join(root, ".hyperflow"), { recursive: true });
  await writeFile(join(root, ".hyperflow", "quality-report.json"), JSON.stringify({ version: 1, overall: "failed", gates, failures: [], warnings: [], recommendations: [], logs: {}, generatedAt: now }), "utf8");
}
