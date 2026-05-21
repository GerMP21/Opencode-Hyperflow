import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState, CURRENT_SCHEMA_VERSION } from "../../src/core/schemas/index.js";
import { hf_run_fuzz } from "../../src/tools/index.js";
import { runFuzzCommand } from "../../src/workflows/commands/fuzz.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("fuzz tools and command", () => {
  it("runs bounded smoke fuzz and records reproducibility evidence", async () => {
    const root = await fuzzProject("fuzz-smoke");

    const result = await hf_run_fuzz({ targetDir: root, mode: "smoke", runs: 7, seed: 123, command: "node -e \"process.exit(0)\"" });

    expect(result.ok).toBe(true);
    expect(result.run.runs).toBe(7);
    expect(result.run.reproducibility.seed).toBe(123);
    expect(result.run.reproducibility.casesPath).toContain(".hyperflow/fuzz/smoke-123-cases.json");
    await expect(readFile(join(root, ".hyperflow", "fuzz", "latest.json"), "utf8")).resolves.toContain("reproducibility");
    await expect(readFile(join(root, ".hyperflow", "fuzz", "smoke-123-cases.json"), "utf8")).resolves.toContain("boundary");
  });

  it("rejects deep fuzz unless explicitly approved", async () => {
    const root = await fuzzProject("fuzz-deep");

    const result = await runFuzzCommand({ target: root, mode: "deep" });

    expect(result.ok).toBe(false);
    expect(result.fuzz.status).toBe("rejected");
    expect(result.nextAction).toContain("explicit approval");
  });
});

async function fuzzProject(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  await mkdir(join(root, ".hyperflow"), { recursive: true });
  const repository = new ArtifactRepository(root);
  await repository.writeState({ ...createInitialState(name, "2026-01-01T00:00:00.000Z"), phase: "TEST_STRATEGY_READY", project: { name, root, languages: ["JavaScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: "detected" } });
  await repository.writeTestMap({ version: CURRENT_SCHEMA_VERSION, language: "JavaScript", framework: null, packageManager: "npm", unit: null, integration: null, bdd: null, property: "node -e \"process.exit(0)\"", fuzz: "node -e \"process.exit(0)\"", coverage: null, lint: null, typecheck: null, commands: {}, missingDependencies: [] });
  return root;
}
