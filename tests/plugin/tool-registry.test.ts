import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import { buildToolRegistry, declaredToolEffects, type ToolEntry } from "../../src/plugin/tool-registry.js";
import * as tools from "../../src/tools/index.js";

/**
 * The PRD's 36 tool names, plus the six additions the documentation declares.
 * The registry is checked against this list so the tool surface cannot drift.
 */
const PRD_TOOLS = [
  "hf_activate_plan",
  "hf_atomize_prd",
  "hf_compact_context",
  "hf_detect_behavior_drift",
  "hf_detect_project_conventions",
  "hf_detect_spec_drift",
  "hf_detect_stack",
  "hf_doctor",
  "hf_generate_ci",
  "hf_generate_release_notes",
  "hf_generate_test_command",
  "hf_handoff",
  "hf_ingest_prd",
  "hf_next_task",
  "hf_parse_failures",
  "hf_prompt_for_stack",
  "hf_read_state",
  "hf_resolve_question",
  "hf_run_ablation",
  "hf_run_bdd",
  "hf_run_coverage",
  "hf_run_fuzz",
  "hf_run_lint",
  "hf_run_tests",
  "hf_run_typecheck",
  "hf_score_quality",
  "hf_select_tests",
  "hf_update_task",
  "hf_validate_plan",
  "hf_validate_specs",
  "hf_write_atomic_decision",
  "hf_write_atomic_question",
  "hf_write_atomic_spec",
  "hf_write_plan",
  "hf_write_state",
  "hf_write_tasks",
] as const;

const DECLARED_ADDITIONS = [
  "hf_begin_task",
  "hf_complete_task",
  "hf_record_attempt",
  "hf_request_approval",
  "hf_security_audit",
  "hf_verify_project",
  "hf_write_bdd",
] as const;

const EXPECTED_TOOLS = [...PRD_TOOLS, ...DECLARED_ADDITIONS];

/** A sample input per tool, shaped like the schema the tool declares. */
const SAMPLES: Record<string, Record<string, unknown>> = {
  hf_activate_plan: { planId: "PLAN-0001" },
  hf_atomize_prd: { sourcePath: "/tmp/prd.md", sourceRelativePath: "docs/prd.md", raw: "# PRD", sections: [] },
  hf_compact_context: { phase: "PLANNING" },
  hf_detect_behavior_drift: { changedFiles: [] },
  hf_doctor: {},
  hf_generate_release_notes: { version: "1.0.0" },
  hf_generate_test_command: { taskId: "TASK-0001" },
  hf_handoff: { status: "completed", summary: "done" },
  hf_ingest_prd: { prdPath: "docs/prd.md" },
  hf_parse_failures: { log: "boom" },
  hf_resolve_question: { questionId: "Q-0001", answer: "yes" },
  hf_run_ablation: { target: "canAccess", targetFile: "src/auth.ts", find: "return true", replace: "return false" },
  // Two cases keep the contract run fast: an earlier tool configures a real fuzz target,
  // and the default smoke budget would spawn it a hundred times.
  hf_run_fuzz: { runs: 2 },
  hf_run_tests: { kind: "unit" },
  hf_update_task: { taskId: "TASK-0001", status: "in_progress" },
  hf_validate_plan: { planId: "PLAN-0001" },
  hf_write_atomic_decision: { title: "A decision" },
  hf_write_atomic_question: { title: "A question" },
  hf_write_atomic_spec: { title: "A specification" },
  hf_write_plan: { title: "A plan" },
  hf_write_state: { currentTaskId: "TASK-0001" },
  hf_write_bdd: { taskId: "TASK-0001" },
  hf_begin_task: { taskId: "TASK-0001" },
  hf_record_attempt: { taskId: "TASK-0001" },
  hf_complete_task: { taskId: "TASK-0001" },
  hf_request_approval: { kind: "commit", resources: ["src/a.ts"] },
};

async function fixtureProject(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-registry-"));
  await mkdir(join(root, ".hyperflow", "verification"), { recursive: true });
  await writeFile(
    join(root, ".hyperflow", "state.json"),
    JSON.stringify({
      version: 1,
      phase: "INITIALIZED",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      project: {
        name: "fixture",
        root: ".",
        languages: [],
        frameworks: [],
        packageManager: "npm",
        testRunners: [],
        linters: [],
        typecheck: "tsc",
        ci: null,
        stackStatus: "unknown",
      },
      activePlanId: null,
      currentTaskId: null,
      approvals: { specsApproved: false, planApproved: false, dependenciesApproved: [], records: [] },
      artifactCounters: { spec: 0, question: 0, decision: 0, plan: 0 },
      gates: {},
      metrics: { tasksCompleted: 0, repairLoops: 0, fuzzRuns: 0, ablationRuns: 0, planVersions: 0 },
    }),
    "utf8",
  );
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "fixture", version: "1.0.0" }, null, 2), "utf8");
  await writeFile(
    join(root, ".hyperflow", "test-map.json"),
    JSON.stringify({
      version: 1,
      language: "TypeScript",
      framework: "Vitest",
      packageManager: "npm",
      unit: "echo unit-ok",
      integration: null,
      bdd: null,
      property: null,
      fuzz: null,
      coverage: null,
      lint: "echo lint-ok",
      typecheck: "echo typecheck-ok",
      commands: {},
      missingDependencies: []
    }),
    "utf8"
  );
  return root;
}

/** Entries whose declared schema rejects the sample input shaped for that tool. */
function schemaMismatches(registry: readonly ToolEntry[], root: string): string[] {
  return registry
    .filter((tool) => !tool.args.safeParse({ targetDir: root, ...(SAMPLES[tool.name] ?? {}) }).success)
    .map((tool) => tool.name);
}

/**
 * Invokes every entry against a fixture root and collects the TypeErrors. The
 * failure mode this guards against is the old wrapper bug class: a wrapper
 * that passes a scalar where the implementation wants an options object, or
 * reads a field the result does not carry. Those surface as a TypeError, never
 * as a domain error, so a domain refusal is not counted.
 */
async function contractFailures(registry: readonly ToolEntry[], root: string): Promise<string[]> {
  const context = { root, signal: new AbortController().signal };
  const failures: string[] = [];
  for (const tool of registry) {
    const sample = { targetDir: root, ...(SAMPLES[tool.name] ?? {}) };
    try {
      await tool.run(sample as never, context);
    } catch (error) {
      if (error instanceof TypeError) {
        failures.push(`${tool.name}: ${error.message}`);
      }
    }
  }
  return failures;
}

describe("tool registry", () => {
  const registry = buildToolRegistry();

  it("exposes exactly the documented tool surface", () => {
    const names = registry.map((tool) => tool.name).sort();
    expect(names).toEqual([...EXPECTED_TOOLS].sort());
  });

  it("has no duplicate tool names", () => {
    const names = registry.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("gives every tool one stable name under the hf_ prefix", () => {
    for (const tool of registry) {
      expect(tool.name, `${tool.name} is a stable namespaced name`).toMatch(/^hf_[a-z0-9_]+$/);
    }
  });

  it("holds exactly the 43 declared entries", () => {
    expect(registry).toHaveLength(43);
  });

  it("declares an effect for every entry and nothing extra", () => {
    const declared = declaredToolEffects();
    expect(new Set(declared)).toEqual(new Set(registry.map((tool) => tool.name)));
    for (const tool of registry) {
      expect(tool.effect, `${tool.name} effect`).toBeDefined();
      if (tool.effect !== "read" && tool.effect !== "shell") {
        expect(tool.effectTarget, `${tool.name} write target`).toBeDefined();
      }
    }
  });

  it("gives every tool a description and a schema", () => {
    for (const tool of registry) {
      expect(tool.description.length, `${tool.name} description`).toBeGreaterThan(10);
      expect(tool.args, `${tool.name} schema`).toBeDefined();
      expect(typeof tool.run, `${tool.name} implementation`).toBe("function");
    }
  });

  it("converts every schema to JSON Schema for the host", () => {
    // The host receives each schema through Standard Schema and asks it for a
    // JSON Schema to show the model. A schema zod cannot represent (a
    // transform, a function, a bigint) would break only that tool, and only on
    // the host, so every entry is converted here through both paths.
    for (const tool of registry) {
      const viaStandard = tool.args["~standard"].jsonSchema.input({ target: "draft-2020-12" });
      const viaZod = z.toJSONSchema(tool.args, { io: "input" });
      expect(viaStandard, `${tool.name} standard JSON Schema`).toMatchObject({ type: "object" });
      expect(viaZod, `${tool.name} zod JSON Schema`).toMatchObject({ type: "object" });
    }
  });

  it("declares arguments that match the implementation", async () => {
    const root = await fixtureProject();
    expect(schemaMismatches(registry, root)).toEqual([]);
  });

  it("never fails a tool with a type error", async () => {
    const root = await fixtureProject();
    expect(await contractFailures(registry, root)).toEqual([]);
  }, 60_000);

  it("catches an entry whose argument shape is deliberately wrong", async () => {
    // The contract checks are only worth having if they fail. Two sabotaged
    // entries stand in for the two historical bug shapes.
    const root = await fixtureProject();
    const readState = registry.find((tool) => tool.name === "hf_read_state") as ToolEntry;
    const scalarWrapper: ToolEntry = {
      ...readState,
      // Passes the bare path where the implementation expects an options object.
      run: async (input) => tools.hf_read_state((input as { targetDir: string }).targetDir as never),
    };
    const wrongSchema: ToolEntry = { ...readState, name: "hf_update_task", args: z.object({ taskId: z.number() }) };

    const caught = await contractFailures([scalarWrapper], root);
    expect(caught).toHaveLength(1);
    expect(caught[0]).toMatch(/^hf_read_state: /);
    expect(caught[0]).not.toContain("is not a function");
    expect(schemaMismatches([wrongSchema], root)).toEqual(["hf_update_task"]);
  });

  it("resolves the project root from the host when no target is given", async () => {
    const root = await fixtureProject();
    const context = { root, signal: new AbortController().signal };
    const readState = registry.find((tool) => tool.name === "hf_read_state") as ToolEntry;

    const result = (await readState.run({} as never, context)) as { ok: boolean; state: { phase: string } | null };

    expect(result.ok).toBe(true);
    expect(result.state?.phase).toBe("INITIALIZED");
  });

  it("refuses a direct phase write", async () => {
    const root = await fixtureProject();
    const context = { root, signal: new AbortController().signal };
    const writeState = registry.find((tool) => tool.name === "hf_write_state") as ToolEntry;

    const result = (await writeState.run({ phase: "IMPLEMENTED" } as never, context)) as { ok: boolean; refused?: string };

    expect(result.ok).toBe(false);
    expect(result.refused).toContain("phase");
  });

  it("rejects approval fields and terminal task statuses at the schema boundary", () => {
    const writeState = registry.find((tool) => tool.name === "hf_write_state") as ToolEntry;
    const updateTask = registry.find((tool) => tool.name === "hf_update_task") as ToolEntry;

    expect(writeState.args.safeParse({ targetDir: "/tmp/x", approvals: { specsApproved: true } }).success).toBe(false);
    expect(updateTask.args.safeParse({ targetDir: "/tmp/x", taskId: "TASK-0001", status: "completed" }).success).toBe(false);
    expect(updateTask.args.safeParse({ targetDir: "/tmp/x", taskId: "TASK-0001", status: "passed" }).success).toBe(false);
    expect(updateTask.args.safeParse({ targetDir: "/tmp/x", taskId: "TASK-0001", status: "blocked" }).success).toBe(true);
  });

  it("registers the approval request and not the resolution path", () => {
    const names = registry.map((tool) => tool.name);

    expect(names).toContain("hf_request_approval");
    expect(names).not.toContain("hf_resolve_approval");
  });

  it("creates one pending approval through the request tool", async () => {
    const root = await fixtureProject();
    const context = { root, signal: new AbortController().signal };
    const request = registry.find((tool) => tool.name === "hf_request_approval") as ToolEntry;

    const result = (await request.run({ targetDir: root, kind: "commit", resources: ["src/a.ts"] }, context)) as {
      ok: boolean;
      approval?: { id: string; status: string };
    };

    expect(result.ok).toBe(true);
    expect(result.approval?.status).toBe("pending");
  });

  it("runs only a configured test kind, never a raw command", async () => {
    const root = await fixtureProject();
    const context = { root, signal: new AbortController().signal };
    const runTests = registry.find((tool) => tool.name === "hf_run_tests") as ToolEntry;

    expect(runTests.args.safeParse({ targetDir: root, command: "docker compose up -d" }).success).toBe(false);
    expect(runTests.args.safeParse({ targetDir: root, kind: "unit" }).success).toBe(true);

    const ran = (await runTests.run({ targetDir: root, kind: "unit" }, context)) as {
      ok: boolean;
      command: string | null;
      result: { ok: boolean } | null;
    };
    expect(ran.ok).toBe(true);
    expect(ran.command).toBe("echo unit-ok");
    expect(ran.result?.ok).toBe(true);

    const refused = (await runTests.run({ targetDir: root, kind: "integration" }, context)) as {
      ok: boolean;
      result: null;
      message: string;
    };
    expect(refused.ok).toBe(false);
    expect(refused.result).toBeNull();
    expect(refused.message).toContain("No integration command");
  });

  it("rejects a raw command on every command-running tool schema", () => {
    for (const name of ["hf_run_lint", "hf_run_typecheck", "hf_run_coverage", "hf_run_bdd", "hf_run_fuzz", "hf_run_ablation"]) {
      const tool = registry.find((candidate) => candidate.name === name) as ToolEntry;
      const sample = name === "hf_run_ablation"
        ? { targetDir: "/tmp/x", target: "a", targetFile: "src/a.ts", find: "a", replace: "b", command: "docker compose up -d" }
        : { targetDir: "/tmp/x", command: "docker compose up -d" };
      expect(tool.args.safeParse(sample).success, `${name} rejects a raw command`).toBe(false);
    }
  });
});
