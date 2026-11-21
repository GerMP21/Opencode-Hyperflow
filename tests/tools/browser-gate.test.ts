import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository, atomicWriteJson } from "../../src/core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, createInitialState } from "../../src/core/schemas/index.js";
import { hf_verify_project, type VerifyProjectResult } from "../../src/tools/index.js";

const roots: string[] = [];
const PASS = 'node -e "process.exit(0)"';
const FAIL = 'node -e "process.exit(1)"';

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function browserGate(result: VerifyProjectResult) {
  const found = result.report.gates.find((candidate) => candidate.id === "browserE2ePasses");
  expect(found, "browser gate is recorded").toBeDefined();
  return found as NonNullable<typeof found>;
}

async function evidenceExists(root: string, relativePath: string | null | undefined): Promise<boolean> {
  if (relativePath === null || relativePath === undefined) return false;
  return stat(join(root, relativePath)).then(() => true).catch(() => false);
}

describe("optional browser end-to-end gate", () => {
  it("reports setup-required when the gate is configured but no suite is declared", async () => {
    const root = await browserProject("setup", null);
    await atomicWriteJson(join(root, ".hyperflow", "quality-gates.json"), {
      version: CURRENT_SCHEMA_VERSION,
      gates: [
        {
          id: "browserE2ePasses",
          name: "Browser e2e passes",
          status: "pending",
          command: null,
          required: false,
          lastRunAt: null,
          details: null
        }
      ]
    });

    const result = await hf_verify_project({ targetDir: root });
    const gate = browserGate(result);

    expect(gate.status).toBe("setup-required");
    expect(gate.required).toBe(false);
    expect(result.report.failures.some((failure) => failure.startsWith("browserE2ePasses"))).toBe(false);
    await expect(evidenceExists(root, gate.evidence)).resolves.toBe(true);
  });

  it("fails a configured browser suite and preserves its output as evidence", async () => {
    const root = await browserProject("failed", FAIL);

    const result = await hf_verify_project({ targetDir: root });
    const gate = browserGate(result);

    expect(gate.status).toBe("failed");
    expect(gate.command).toBe(FAIL);
    expect(gate.evidence).toContain(".hyperflow/verification/browser.log");
    await expect(evidenceExists(root, gate.evidence)).resolves.toBe(true);
    const log = await readFile(join(root, gate.evidence ?? ""), "utf8");
    expect(log).toContain("exit: 1");
  });

  it("passes a configured browser suite and links the evidence", async () => {
    const root = await browserProject("passed", PASS);

    const result = await hf_verify_project({ targetDir: root });
    const gate = browserGate(result);

    expect(gate.status).toBe("passed");
    expect(gate.evidence).toContain(".hyperflow/verification/browser.log");
    expect(result.report.logs.browserE2ePasses).toBe(gate.evidence);
    await expect(evidenceExists(root, gate.evidence)).resolves.toBe(true);
  });
});

async function browserProject(name: string, browser: string | null): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-browser-gate-${name}-`));
  roots.push(root);
  await Promise.all([
    mkdir(join(root, ".hyperflow", "specs"), { recursive: true }),
    mkdir(join(root, ".hyperflow", "questions"), { recursive: true }),
    mkdir(join(root, ".hyperflow", "plans"), { recursive: true }),
    mkdir(join(root, ".hyperflow", "verification"), { recursive: true }),
    mkdir(join(root, ".hyperflow", "fuzz"), { recursive: true }),
    mkdir(join(root, ".hyperflow", "ablation"), { recursive: true })
  ]);
  const repository = new ArtifactRepository(root);
  const initial = createInitialState(name, "2026-01-01T00:00:00.000Z");
  await repository.writeState({
    ...initial,
    phase: "VERIFIED",
    project: { ...initial.project, name, root, languages: ["TypeScript"], frameworks: [], packageManager: "npm", ci: null, stackStatus: "detected" }
  });
  await repository.writeTestMap({
    version: CURRENT_SCHEMA_VERSION,
    language: "TypeScript",
    framework: "Vitest",
    packageManager: "npm",
    unit: null,
    integration: null,
    bdd: null,
    property: null,
    fuzz: null,
    coverage: null,
    lint: null,
    typecheck: null,
    browser,
    commands: {},
    missingDependencies: []
  });
  return root;
}
