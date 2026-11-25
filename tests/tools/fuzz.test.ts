import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState, CURRENT_SCHEMA_VERSION } from "../../src/core/schemas/index.js";
import { hf_run_fuzz } from "../../src/tools/index.js";
import { runFuzzCommand } from "../../src/workflows/commands/fuzz.js";

const roots: string[] = [];
const PASS = "node -e \"process.exit(0)\"";

afterEach(async () => {
  delete process.env.HYPERFLOW_TEST_FAIL_CASE;
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("fuzz tools and command", () => {
  it("executes every generated case against the target and records reproducibility evidence", async () => {
    const root = await fuzzProject("fuzz-smoke", { fuzz: PASS });

    const result = await hf_run_fuzz({ targetDir: root, mode: "smoke", runs: 7, seed: 123, command: PASS });

    expect(result.ok).toBe(true);
    expect(result.run.status).toBe("passed");
    expect(result.run.runs).toBe(7);
    expect(result.run.requestedRuns).toBe(7);
    expect(result.run.cases).toHaveLength(7);
    expect(result.run.cases.every((testCase) => testCase.outcome === "pass")).toBe(true);
    expect(result.run.invocation.method).toBe("argv-file+stdin");
    expect(result.run.reproducibility.seed).toBe(123);
    expect(result.run.reproducibility.caseCount).toBe(7);
    expect(result.run.reproducibility.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(result.run.reproducibility.casesPath).toContain(".hyperflow/fuzz/smoke-123-cases.json");
    expect(result.run.reproducibility.logPath).toContain(".hyperflow/fuzz/fuzz-smoke-123.log");
    await expect(readFile(join(root, ".hyperflow", "fuzz", "latest.json"), "utf8")).resolves.toContain("reproducibility");
    await expect(readFile(join(root, ".hyperflow", "fuzz", "smoke-123-cases.json"), "utf8")).resolves.toContain("boundary");
    await expect(readFile(join(root, ".hyperflow", "fuzz", "fuzz-smoke-123.log"), "utf8")).resolves.toContain("outcome=pass");
  });

  it("feeds recorded cases to a real target and reports the failing case", async () => {
    const root = await fuzzProject("fuzz-target", { fuzz: PASS });
    // Discover the deterministic case sequence first so the harness fails on a
    // real generated input rather than a hand-written string.
    const discovery = await hf_run_fuzz({ targetDir: root, mode: "smoke", runs: 10, seed: 77, command: PASS });
    const chosen = discovery.run.cases.find((testCase) => testCase.input !== "");
    expect(chosen).toBeDefined();

    await writeFile(join(root, "harness.cjs"), [
      "const fs = require('node:fs');",
      "const input = fs.readFileSync(process.argv[2], 'utf8');",
      "if (input === process.env.HYPERFLOW_TEST_FAIL_CASE) {",
      "  console.error('rejected input');",
      "  process.exit(3);",
      "}",
      "process.exit(0);",
      ""
    ].join("\n"), "utf8");
    process.env.HYPERFLOW_TEST_FAIL_CASE = chosen?.input ?? "";
    let result: Awaited<ReturnType<typeof hf_run_fuzz>>;
    try {
      result = await hf_run_fuzz({ targetDir: root, mode: "smoke", runs: 10, seed: 77, command: "node harness.cjs" });
    } finally {
      delete process.env.HYPERFLOW_TEST_FAIL_CASE;
    }

    expect(result.ok).toBe(false);
    expect(result.run.status).toBe("failed");
    // Every generated case reached the target; only the chosen one failed.
    expect(result.run.runs).toBe(10);
    expect(result.run.cases).toHaveLength(10);
    expect(result.run.failures).toHaveLength(1);
    expect(result.run.failures[0]).toMatchObject({ outcome: "fail", exitCode: 3, input: chosen?.input });
    expect(result.run.exitStatus).toBe(3);
    expect(result.run.details).toContain("first failure at case");
  }, 20_000);

  it("reproduces the same case sequence byte-for-byte from the same seed", async () => {
    const root = await fuzzProject("fuzz-replay", { fuzz: PASS });

    const first = await hf_run_fuzz({ targetDir: root, mode: "smoke", runs: 12, seed: 4242, command: PASS });
    const firstCasesPath = join(root, first.run.reproducibility.casesPath);
    const firstCasesFile = await readFile(firstCasesPath, "utf8");
    const second = await hf_run_fuzz({ targetDir: root, mode: "smoke", runs: 12, seed: 4242, command: PASS });
    const secondCasesFile = await readFile(join(root, second.run.reproducibility.casesPath), "utf8");

    expect(second.run.cases.map((testCase) => testCase.input)).toEqual(first.run.cases.map((testCase) => testCase.input));
    expect(JSON.stringify(second.run.cases)).toBe(JSON.stringify(first.run.cases));
    expect(second.run.reproducibility.digest).toBe(first.run.reproducibility.digest);
    expect(secondCasesFile).toBe(firstCasesFile);
  }, 20_000);

  it("reports setup-required when no harness is configured", async () => {
    const root = await fuzzProject("fuzz-unconfigured", { fuzz: null, property: null });

    const result = await hf_run_fuzz({ targetDir: root, mode: "smoke", runs: 5, seed: 9 });

    expect(result.ok).toBe(false);
    expect(result.run.status).toBe("setup-required");
    expect(result.run.command).toBeNull();
    expect(result.run.runs).toBe(0);
    expect(result.run.cases).toHaveLength(5);
    expect(result.run.cases.every((testCase) => testCase.outcome === null)).toBe(true);
    expect(result.run.details).toContain("Setup required");
  });

  it("rejects deep fuzz unless explicitly approved", async () => {
    const root = await fuzzProject("fuzz-deep", { fuzz: PASS });

    const result = await runFuzzCommand({ target: root, mode: "deep" });

    expect(result.ok).toBe(false);
    expect(result.fuzz.status).toBe("rejected");
    expect(result.nextAction).toContain("explicit approval");
  });
});

interface FuzzProjectOptions {
  fuzz: string | null;
  property?: string | null;
}

async function fuzzProject(name: string, options: FuzzProjectOptions): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-${name}-`));
  roots.push(root);
  await mkdir(join(root, ".hyperflow"), { recursive: true });
  const repository = new ArtifactRepository(root);
  await repository.writeState({ ...createInitialState(name, "2026-01-01T00:00:00.000Z"), phase: "TEST_STRATEGY_READY", project: { name, root, languages: ["JavaScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: "detected" } });
  await repository.writeTestMap({
    version: CURRENT_SCHEMA_VERSION,
    language: "JavaScript",
    framework: null,
    packageManager: "npm",
    unit: null,
    integration: null,
    bdd: null,
    property: options.property ?? null,
    fuzz: options.fuzz,
    coverage: null,
    lint: null,
    typecheck: null,
    browser: null,
    commands: {},
    missingDependencies: []
  });
  return root;
}
