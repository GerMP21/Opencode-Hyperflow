import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState } from "../../src/core/schemas/index.js";
import { hf_run_configured_tests } from "../../src/tools/configured-tests.js";
import { hf_run_tests } from "../../src/tools/testing.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

async function project(name: string, unit: string | null): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  await mkdir(join(root, ".hyperflow"), { recursive: true });
  const repository = new ArtifactRepository(root);
  await repository.writeState({ ...createInitialState(name, now), project: { ...createInitialState(name, now).project, root } });
  if (unit !== null) {
    await writeFile(join(root, ".hyperflow", "test-map.json"), `${JSON.stringify({
      version: 1,
      language: null,
      framework: null,
      packageManager: "npm",
      unit,
      integration: null,
      bdd: null,
      property: null,
      fuzz: null,
      coverage: null,
      lint: null,
      typecheck: null,
      commands: {},
      missingDependencies: []
    }, null, 2)}\n`, "utf8");
  }
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("configured command deploy refusal", () => {
  it("refuses a deploy command before spawning and records the refusal", async () => {
    const root = await project("run-deploy", null);

    const result = await hf_run_tests({ targetDir: root, command: "docker compose up -d" });

    expect(result.ok).toBe(false);
    expect(result.refused).toBe(true);
    expect(result.exitCode).toBeNull();
    expect(result.reason).toContain("deployment");
    await expect(readFile(join(root, ".hyperflow", "audit.log"), "utf8")).resolves.toContain("deploy.refused");
  });

  it("runs a non-deploy command normally", async () => {
    const root = await project("run-normal", null);

    const result = await hf_run_tests({ targetDir: root, command: 'node -e "process.exit(0)"' });

    expect(result.ok).toBe(true);
    expect(result.refused).toBeUndefined();
  });

  it("refuses a test-map command that deploys", async () => {
    const root = await project("map-deploy", "bash scripts/deploy.sh");

    const result = await hf_run_configured_tests({ targetDir: root, kind: "unit" });

    expect(result.ok).toBe(false);
    expect(result.result?.refused).toBe(true);
    expect(result.message).toContain("deployment");
  });

  it("runs a configured non-deploy command", async () => {
    const root = await project("map-normal", 'node -e "process.exit(0)"');

    const result = await hf_run_configured_tests({ targetDir: root, kind: "unit" });

    expect(result.ok).toBe(true);
    expect(result.result?.refused).toBeUndefined();
  });
});
