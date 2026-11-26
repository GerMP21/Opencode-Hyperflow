import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository, atomicWriteJson } from "../../src/core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, QualityGatesSchema, createInitialState, gateIds, type ApprovalRecord, type Task } from "../../src/core/schemas/index.js";
import { parseCoveragePercentage, hf_verify_project, type VerifyProjectResult } from "../../src/tools/index.js";
import { writeDefaultQualityGates } from "../../src/workflows/commands/shared.js";

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";
const PASS = 'node -e "process.exit(0)"';

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

interface BaseOptions {
  planApproved?: boolean;
  stackStatus?: "unknown" | "detected" | "selected";
  unitCommand?: string | null;
  typecheckCommand?: string | null;
  lintCommand?: string | null;
  coverageCommand?: string | null;
  approvals?: ApprovalRecord[];
}

async function baseProject(name: string, options: BaseOptions = {}): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `hyperflow-verify-${name}-`));
  roots.push(root);
  await Promise.all([
    mkdir(join(root, ".hyperflow", "specs"), { recursive: true }),
    mkdir(join(root, ".hyperflow", "questions"), { recursive: true }),
    mkdir(join(root, ".hyperflow", "plans"), { recursive: true }),
    mkdir(join(root, ".hyperflow", "verification"), { recursive: true }),
    mkdir(join(root, ".hyperflow", "fuzz"), { recursive: true }),
    mkdir(join(root, ".hyperflow", "ablation"), { recursive: true }),
    mkdir(join(root, "src"), { recursive: true })
  ]);
  const repository = new ArtifactRepository(root);
  const initial = createInitialState(name, now);
  await repository.writeState({
    ...initial,
    phase: "VERIFIED",
    activePlanId: "PLAN-0001",
    project: {
      ...initial.project,
      name,
      root,
      languages: ["TypeScript"],
      frameworks: [],
      packageManager: "npm",
      ci: null,
      stackStatus: options.stackStatus ?? "detected"
    },
    approvals: { specsApproved: true, planApproved: options.planApproved ?? true, dependenciesApproved: [], records: options.approvals ?? [] }
  });
  await repository.writeSpec({
    frontmatter: {
      id: "SPEC-0001",
      title: "Mapped behavior",
      type: "feature",
      status: "confirmed",
      source: "test",
      related_questions: [],
      related_decisions: [],
      acceptance_criteria: ["Mapped behavior works."],
      edge_cases: []
    },
    body: "# Mapped behavior\n"
  });
  await writeFile(join(root, ".hyperflow", "plans", "PLAN-0001.md"), [
    "---",
    'id: "PLAN-0001"',
    'title: "Plan"',
    'status: "active"',
    "version: 1",
    'related_specs: ["SPEC-0001"]',
    "related_decisions: []",
    "blocked_by: []",
    `createdAt: "${now}"`,
    `updatedAt: "${now}"`,
    "---",
    "# Plan",
    ""
  ].join("\n"), "utf8");
  await repository.writeTasks({
    version: CURRENT_SCHEMA_VERSION,
    blocked: [],
    completed: [],
    tasks: [validTask()]
  });
  await repository.writeTestMap({
    version: CURRENT_SCHEMA_VERSION,
    language: "TypeScript",
    framework: "Vitest",
    packageManager: "npm",
    unit: options.unitCommand === undefined ? PASS : options.unitCommand,
    integration: null,
    bdd: null,
    property: null,
    fuzz: null,
    coverage: options.coverageCommand ?? null,
    lint: options.lintCommand === undefined ? PASS : options.lintCommand,
    typecheck: options.typecheckCommand === undefined ? PASS : options.typecheckCommand,
    commands: {},
    missingDependencies: []
  });
  await writeFile(join(root, "src", "feature.ts"), "export const feature = 1;\n", "utf8");
  await atomicWriteJson(join(root, ".hyperflow", "fuzz", "latest.json"), { version: CURRENT_SCHEMA_VERSION, status: "passed", mode: "smoke", runs: 100, seed: 7 });
  await atomicWriteJson(join(root, ".hyperflow", "ablation", "latest.json"), { version: CURRENT_SCHEMA_VERSION, status: "sensitive" });
  return root;
}

function validTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "TASK-0001",
    title: "Mapped task",
    description: "Map one source file.",
    type: "implementation",
    priority: "medium",
    status: "completed",
    planId: "PLAN-0001",
    specIds: ["SPEC-0001"],
    decisionIds: [],
    dependencies: [],
    expectedTests: ["unit"],
    risk: "low",
    parallelizable: true,
    acceptanceCriteria: ["Mapped behavior works."],
    filesLikelyTouched: ["src/feature.ts"],
    related_specs: ["SPEC-0001"],
    related_decisions: [],
    depends_on: [],
    blocked_by: [],
    files: ["src/feature.ts"],
    testRefs: ["unit"],
    ...overrides
  };
}

function gate(result: VerifyProjectResult, id: string) {
  const found = result.report.gates.find((candidate) => candidate.id === id);
  expect(found, `gate ${id} is recorded`).toBeDefined();
  return found as NonNullable<typeof found>;
}

async function evidenceExists(root: string, relativePath: string | null | undefined): Promise<boolean> {
  if (relativePath === null || relativePath === undefined) return false;
  return stat(join(root, relativePath)).then(() => true).catch(() => false);
}

describe("hf_verify_project — complete gate set and evidence", () => {
  it("records all sixteen gates and resolves every evidence reference to a file", async () => {
    const root = await baseProject("all-gates");

    const result = await hf_verify_project({ targetDir: root });

    expect(result.report.gates.map((candidate) => candidate.id)).toEqual([...gateIds]);
    for (const candidate of result.report.gates) {
      expect(candidate.evidence, `${candidate.id} carries evidence`).toBeTruthy();
      expect(result.report.logs[candidate.id]).toBe(candidate.evidence);
      await expect(evidenceExists(root, candidate.evidence)).resolves.toBe(true);
      expect(candidate.durationMs).not.toBeNull();
    }
    expect(result.ok).toBe(true);
  });

  it("records gate results but never moves the phase itself, even when every gate passes", async () => {
    const root = await baseProject("no-phase-write");
    const repository = new ArtifactRepository(root);
    const fixture = await repository.readState();
    if (fixture === null) throw new Error("fixture has no state");
    await repository.writeState({ ...fixture, phase: "IMPLEMENTED" });

    const result = await hf_verify_project({ targetDir: root });

    expect(result.ok).toBe(true);
    const state = await repository.readState();
    expect(state?.phase).toBe("IMPLEMENTED");
    expect(Object.keys(state?.gates ?? {}).sort()).toEqual([...gateIds].sort());
  });
});

describe("openQuestionsResolved", () => {
  it("passes when every recorded question is resolved", async () => {
    const root = await baseProject("questions-resolved");
    await writeQuestion(root, "Q-0001", "resolved");

    const result = await hf_verify_project({ targetDir: root });

    expect(gate(result, "openQuestionsResolved").status).toBe("passed");
  });

  it("fails and names unresolved question ids", async () => {
    const root = await baseProject("questions-unresolved");
    await writeQuestion(root, "Q-0001", "unresolved");

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "openQuestionsResolved");
    expect(recorded.status).toBe("failed");
    expect(recorded.value).toBe(1);
    expect(recorded.details).toContain("Q-0001");
    expect(result.report.failures.join("\n")).toContain("openQuestionsResolved");
  });
});

describe("fuzzSmokePasses", () => {
  it("passes from a passed fuzz run artifact", async () => {
    const root = await baseProject("fuzz-pass");

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "fuzzSmokePasses");
    expect(recorded.status).toBe("passed");
    expect(recorded.value).toBe(100);
    await expect(evidenceExists(root, recorded.evidence)).resolves.toBe(true);
  });

  it("fails from a failed fuzz run artifact", async () => {
    const root = await baseProject("fuzz-fail");
    await atomicWriteJson(join(root, ".hyperflow", "fuzz", "latest.json"), { status: "failed", mode: "smoke", runs: 100, seed: 7 });

    const result = await hf_verify_project({ targetDir: root });

    expect(gate(result, "fuzzSmokePasses").status).toBe("failed");
  });

  it("reports setup-required when no fuzz run was ever recorded", async () => {
    const root = await baseProject("fuzz-missing");
    await rm(join(root, ".hyperflow", "fuzz", "latest.json"));

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "fuzzSmokePasses");
    expect(recorded.status).toBe("setup-required");
    expect(recorded.details).toContain("Setup required");
    expect(result.report.failures.join("\n")).not.toContain("fuzzSmokePasses");
    expect(result.report.warnings.join("\n")).toContain("fuzzSmokePasses");
  });
});

describe("ablationSensitive", () => {
  it("passes when the recorded ablation run is sensitive", async () => {
    const root = await baseProject("ablation-pass");

    const result = await hf_verify_project({ targetDir: root });

    expect(gate(result, "ablationSensitive").status).toBe("passed");
  });

  it("fails when the recorded ablation run is weak", async () => {
    const root = await baseProject("ablation-weak");
    await atomicWriteJson(join(root, ".hyperflow", "ablation", "latest.json"), { status: "weak" });

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "ablationSensitive");
    expect(recorded.status).toBe("failed");
    expect(recorded.details).toContain("weak");
  });

  it("reports setup-required when no ablation run was ever recorded", async () => {
    const root = await baseProject("ablation-missing");
    await rm(join(root, ".hyperflow", "ablation", "latest.json"));

    const result = await hf_verify_project({ targetDir: root });

    expect(gate(result, "ablationSensitive").status).toBe("setup-required");
  });
});

describe("securityReviewPasses", () => {
  it("passes from a clean security audit artifact", async () => {
    const root = await baseProject("security-pass");

    const result = await hf_verify_project({ targetDir: root });

    expect(gate(result, "securityReviewPasses").status).toBe("passed");
  });

  it("fails when the security audit finds a blocking finding", async () => {
    const root = await baseProject("security-fail");
    const repository = new ArtifactRepository(root);
    await repository.writeTasks({
      version: CURRENT_SCHEMA_VERSION,
      blocked: [],
      completed: [],
      tasks: [validTask({ filesLikelyTouched: ["src/feature.ts", "src/auth.ts"], files: ["src/feature.ts", "src/auth.ts"] })]
    });
    await writeFile(join(root, "src", "auth.ts"), 'export const password = "hunter2-super-secret";\n', "utf8");

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "securityReviewPasses");
    expect(recorded.status).toBe("failed");
    expect(recorded.details).toContain("src/auth.ts");
  });
});

describe("specDrift", () => {
  it("passes when drift is within the zero maximum", async () => {
    const root = await baseProject("drift-pass");

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "specDrift");
    expect(recorded.status).toBe("passed");
    expect(recorded.value).toBe(0);
    expect(recorded.maximum).toBe(0);
  });

  it("fails when drift exceeds the zero maximum and names the drifting item", async () => {
    const root = await baseProject("drift-fail");
    await writeFile(join(root, "src", "orphan.ts"), "export const orphan = true;\n", "utf8");

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "specDrift");
    expect(recorded.status).toBe("failed");
    expect(recorded.value).toBe(1);
    expect(recorded.details).toContain("src/orphan.ts");
  });
});

describe("behaviorDriftForRefactor", () => {
  it("fails on unapproved behavior drift", async () => {
    const root = await baseProject("behavior-unapproved");

    const result = await hf_verify_project({ targetDir: root, changedFiles: ["src/feature.ts"] });

    const recorded = gate(result, "behaviorDriftForRefactor");
    expect(recorded.status).toBe("failed");
    expect(recorded.value).toBe(1);
    expect(recorded.details).toContain("src/feature.ts");
  });

  it("reports drift covered by an approval as approved rather than zero drift", async () => {
    const approval: ApprovalRecord = {
      id: "approval-refactor",
      kind: "refactor-behavior-change",
      status: "approved",
      requestedAt: now,
      resolvedAt: now,
      reason: "Behavior change is intended.",
      relatedArtifacts: []
    };
    const root = await baseProject("behavior-approved", { approvals: [approval] });

    const result = await hf_verify_project({ targetDir: root, changedFiles: ["src/feature.ts"] });

    const recorded = gate(result, "behaviorDriftForRefactor");
    expect(recorded.status).toBe("passed");
    expect(recorded.value).toBe(0);
    expect(recorded.details).toContain("covered by an approval");
    const evidence = JSON.parse(await readFile(join(root, recorded.evidence ?? ""), "utf8")) as { evidence: { approved: string[] } };
    expect(evidence.evidence.approved).toContain("src/feature.ts");
  });
});

describe("coverageMinimum", () => {
  it("parses the measured percentage and fails below the threshold", async () => {
    const root = await baseProject("coverage-low", { coverageCommand: 'node -e "console.log(\'All files | 70 | 80 | 90 | 100 |\')"' });

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "coverageMinimum");
    expect(recorded.status).toBe("failed");
    expect(recorded.value).toBe(70);
    expect(recorded.threshold).toBe(80);
    expect(recorded.details).toContain("70");
    expect(recorded.details).toContain("80");
    expect(result.report.warnings.join("\n")).toContain("coverageMinimum");
  });

  it("passes when the percentage meets the threshold even if the command exit code is non-zero", async () => {
    const root = await baseProject("coverage-high", { coverageCommand: 'node -e "console.log(\'All files | 90 |\'); process.exit(1)"' });

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "coverageMinimum");
    expect(recorded.status).toBe("passed");
    expect(recorded.value).toBe(90);
  });

  it("does not pass when the percentage cannot be parsed and preserves the raw output", async () => {
    const root = await baseProject("coverage-unparseable", { coverageCommand: 'node -e "console.log(\'coverage report unavailable\')"' });

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "coverageMinimum");
    expect(recorded.status).toBe("failed");
    expect(recorded.value).toBeNull();
    expect(recorded.details).toContain("no percentage could be parsed");
    const raw = await readFile(join(root, recorded.evidence ?? ""), "utf8");
    expect(raw).toContain("coverage report unavailable");
  });

  it("extracts percentages from common reporter formats", () => {
    expect(parseCoveragePercentage("All files | 71.5 | 60 | 80 | 70 |")).toBe(71.5);
    expect(parseCoveragePercentage("Lines        : 82.4% ( 10/12 )")).toBe(82.4);
    expect(parseCoveragePercentage("coverage: 65%")).toBe(65);
    expect(parseCoveragePercentage("no numbers here")).toBeNull();
  });
});

describe("authoritative process gates", () => {
  it("specsAtomic fails on a spec file that lacks required content", async () => {
    const root = await baseProject("specs-incomplete");
    await writeFile(join(root, ".hyperflow", "specs", "SPEC-0001.md"), [
      "---",
      'id: "SPEC-0001"',
      'title: "Incomplete"',
      'type: "feature"',
      'status: "confirmed"',
      "source: null",
      "related_questions: []",
      "related_decisions: []",
      "acceptance_criteria: []",
      "edge_cases: []",
      "---",
      "# Incomplete",
      ""
    ].join("\n"), "utf8");

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "specsAtomic");
    expect(recorded.status).toBe("failed");
    expect(recorded.details).toContain("acceptance criteria");
  });

  it("specsAtomic does not pass merely because a spec file exists", async () => {
    const root = await baseProject("specs-valid");
    const result = await hf_verify_project({ targetDir: root });

    expect(gate(result, "specsAtomic").status).toBe("passed");
    expect(gate(result, "specsAtomic").value).toBe(1);
  });

  it("planApproved fails when the plan file exists but no approval is recorded", async () => {
    const root = await baseProject("plan-unapproved", { planApproved: false });

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "planApproved");
    expect(recorded.status).toBe("failed");
    expect(recorded.details).toContain("Missing recorded plan approval");
  });

  it("preserves configured commands and unevaluated entries while updating statuses", async () => {
    const root = await baseProject("gate-merge", { unitCommand: PASS });
    await atomicWriteJson(join(root, ".hyperflow", "quality-gates.json"), {
      version: 1,
      gates: [
        { id: "specDrift", name: "Spec drift", status: "pending", command: "custom-drift", required: true, lastRunAt: null, details: null, threshold: null, maximum: 0 },
        { id: "legacyGate", name: "Legacy gate", status: "pending", command: "legacy", required: false, lastRunAt: null, details: null }
      ]
    });

    await hf_verify_project({ targetDir: root });

    const stored = QualityGatesSchema.parse(JSON.parse(await readFile(join(root, ".hyperflow", "quality-gates.json"), "utf8")) as unknown);
    const specDrift = stored.gates.find((entry) => entry.id === "specDrift");
    expect(specDrift?.command).toBe("custom-drift");
    expect(specDrift?.status).not.toBe("pending");
    expect(stored.gates.find((entry) => entry.id === "legacyGate")?.command).toBe("legacy");
    expect(stored.gates.find((entry) => entry.id === "stackKnown")?.status).toBe("passed");
    expect(stored.gates).toHaveLength(17);
  });

  it("does not treat a historical approval record as current when the flag is cleared", async () => {
    const root = await baseProject("plan-stale-record", {
      planApproved: false,
      approvals: [
        { id: "APR-0001", kind: "plan", status: "approved", requestedAt: now, resolvedAt: now, reason: null, relatedArtifacts: [] }
      ]
    });

    const result = await hf_verify_project({ targetDir: root });

    expect(gate(result, "planApproved").status).toBe("failed");
    expect(gate(result, "planApproved").details).toContain("Missing recorded plan approval");
  });

  it("planApproved passes from the recorded approval", async () => {
    const root = await baseProject("plan-approved");
    const result = await hf_verify_project({ targetDir: root });

    expect(gate(result, "planApproved").status).toBe("passed");
  });

  it("tasksAtomic fails on a task without a done condition", async () => {
    const root = await baseProject("tasks-no-done-condition");
    const repository = new ArtifactRepository(root);
    await repository.writeTasks({ version: CURRENT_SCHEMA_VERSION, blocked: [], completed: [], tasks: [validTask({ acceptanceCriteria: [] })] });

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "tasksAtomic");
    expect(recorded.status).toBe("failed");
    expect(recorded.details).toContain("TASK-0001");
    expect(recorded.details).toContain("done condition");
  });

  it("tasksAtomic fails on an unknown dependency", async () => {
    const root = await baseProject("tasks-unknown-dependency");
    const repository = new ArtifactRepository(root);
    await repository.writeTasks({ version: CURRENT_SCHEMA_VERSION, blocked: [], completed: [], tasks: [validTask({ dependencies: ["TASK-9999"] })] });

    const result = await hf_verify_project({ targetDir: root });

    const recorded = gate(result, "tasksAtomic");
    expect(recorded.status).toBe("failed");
    expect(recorded.details).toContain("TASK-9999");
  });

  it("testsExist fails when no test command and no test file exist", async () => {
    const root = await baseProject("tests-missing", { unitCommand: null, typecheckCommand: null, lintCommand: null });
    const repository = new ArtifactRepository(root);
    await repository.writeTestMap({
      version: CURRENT_SCHEMA_VERSION,
      language: "TypeScript",
      framework: null,
      packageManager: "npm",
      unit: null,
      integration: null,
      bdd: null,
      property: null,
      fuzz: null,
      coverage: null,
      lint: null,
      typecheck: null,
      commands: {},
      missingDependencies: []
    });

    const result = await hf_verify_project({ targetDir: root });

    expect(gate(result, "testsExist").status).toBe("failed");
  });

  it("stackKnown fails when the recorded stack is still unknown", async () => {
    const root = await baseProject("stack-unknown", { stackStatus: "unknown" });

    const result = await hf_verify_project({ targetDir: root });

    expect(gate(result, "stackKnown").status).toBe("failed");
  }, 20_000);
});

describe("default gate configuration", () => {
  it("writes all sixteen gates with the PRD required-ness and limits", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-default-gates-"));
    roots.push(root);
    const path = await writeDefaultQualityGates(root);
    const parsed = JSON.parse(await readFile(path, "utf8")) as { gates: Array<{ id: string; required: boolean; threshold?: number | null; maximum?: number | null }> };

    expect(parsed.gates.map((candidate) => candidate.id)).toEqual([...gateIds]);
    expect(parsed.gates.filter((candidate) => !candidate.required).map((candidate) => candidate.id)).toEqual(["coverageMinimum", "bddPasses"]);
    expect(parsed.gates.find((candidate) => candidate.id === "coverageMinimum")?.threshold).toBe(80);
    expect(parsed.gates.find((candidate) => candidate.id === "specDrift")?.maximum).toBe(0);
    expect(parsed.gates.find((candidate) => candidate.id === "behaviorDriftForRefactor")?.maximum).toBe(0);
  });

  it("loads a legacy configuration and maps its ids onto the current gates", async () => {
    const root = await baseProject("legacy-config");
    await atomicWriteJson(join(root, ".hyperflow", "quality-gates.json"), {
      version: CURRENT_SCHEMA_VERSION,
      gates: [
        { id: "unit", name: "Unit tests", status: "pending", command: null, required: false, lastRunAt: null, details: null },
        { id: "coverage", name: "Coverage", status: "pending", command: null, required: false, threshold: 95, lastRunAt: null, details: null }
      ]
    });

    const result = await hf_verify_project({ targetDir: root });

    expect(gate(result, "unitTestsPass").required).toBe(false);
    expect(gate(result, "coverageMinimum").threshold).toBe(95);
    expect(result.report.gates).toHaveLength(16);
  });
});

async function writeQuestion(root: string, id: string, status: "resolved" | "unresolved"): Promise<void> {
  await writeFile(join(root, ".hyperflow", "questions", `${id}.md`), [
    "---",
    `id: "${id}"`,
    'title: "Question"',
    `status: "${status}"`,
    "blocks: []",
    'reason: "Clarify."',
    status === "resolved" ? 'answer: "Answered."' : "answer: null",
    "resolved_by: null",
    "---",
    "# Question",
    ""
  ].join("\n"), "utf8");
}
