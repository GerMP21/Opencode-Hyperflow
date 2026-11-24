import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState, type ActiveChange, type State } from "../../src/core/schemas/index.js";
import { createToolGuard } from "../../src/plugin/hooks.js";
import { createRuntime } from "../../src/plugin/runtime.js";
import { hf_request_approval, hf_resolve_approval } from "../../src/tools/approvals.js";

/**
 * The tool guard's change-workflow gates (tasks 5.8 and 5.9).
 *
 * A project with an active bugfix or refactor is evaluated against the
 * BUGFIX/REFACTOR permission rows with the workflow's precondition, so an
 * application-code edit is refused until the evidence exists — and the
 * refusal names the missing precondition. A project with no active change
 * keeps the ordinary phase-table behaviour.
 */

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function bugfix(observed: boolean): ActiveChange {
  return {
    mode: "bugfix",
    specId: "SPEC-BUG-0001",
    taskId: "TASK-0001",
    precondition: { regressionTestObserved: observed }
  };
}

function refactor(precondition: ActiveChange["precondition"]): ActiveChange {
  return {
    mode: "refactor",
    specId: "SPEC-REFACTOR-0001",
    taskId: "TASK-0002",
    precondition
  };
}

async function project(activeChange: ActiveChange | undefined, phase: State["phase"] = "IMPLEMENTING"): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-workflow-guard-"));
  roots.push(root);
  await mkdir(join(root, ".hyperflow", "specs"), { recursive: true });
  const repository = new ArtifactRepository(root);
  const base = createInitialState("guard", now);
  await repository.writeState({
    ...base,
    phase,
    ...(activeChange === undefined ? {} : { activeChange })
  });
  return root;
}

const editInvoices = { tool: "edit", input: { filePath: "src/invoice.ts" } } as const;
const editBilling = { tool: "edit", input: { filePath: "src/ledger.ts" } } as const;

describe("bugfix regression-first gate", () => {
  it("refuses an application-code edit and names the missing regression test", async () => {
    const root = await project(bugfix(false));
    const guard = createToolGuard(createRuntime(root));

    await expect(guard(editInvoices)).rejects.toThrow(
      /Phase: BUGFIX[\s\S]*Target: src\/invoice\.ts[\s\S]*requires a regression test reproducing the defect to exist and be observed failing/
    );
  });

  it("permits an application-code edit once the failure was observed", async () => {
    const root = await project(bugfix(true));
    const guard = createToolGuard(createRuntime(root));

    await expect(guard(editInvoices)).resolves.toBeUndefined();
  });
});

describe("refactor characterization-first gate", () => {
  it("refuses an application-code edit and names the missing characterization tests", async () => {
    const root = await project(refactor({ characterizationSufficient: false, changesBehavior: false }));
    const guard = createToolGuard(createRuntime(root));

    await expect(guard(editBilling)).rejects.toThrow(
      /Phase: REFACTOR[\s\S]*Target: src\/ledger\.ts[\s\S]*requires characterization tests to exist or be confirmed sufficient/
    );
  });

  it("permits an application-code edit once characterization is judged sufficient", async () => {
    const root = await project(refactor({ characterizationSufficient: true, changesBehavior: false }));
    const guard = createToolGuard(createRuntime(root));

    await expect(guard(editBilling)).resolves.toBeUndefined();
  });

  it("requires a behavior-change grant before an edit that changes observable behavior", async () => {
    const root = await project(refactor({ characterizationSufficient: true, changesBehavior: true }));
    const guard = createToolGuard(createRuntime(root));

    await expect(guard(editBilling)).rejects.toThrow(/refactor-behavior-change/);

    const requested = await hf_request_approval({ targetDir: root, kind: "refactor-behavior-change", resources: ["src/ledger.ts"] });
    await hf_resolve_approval({ targetDir: root, approvalId: requested.approval?.id ?? "", decision: "approved" });

    await expect(guard(editBilling)).resolves.toBeUndefined();
  });
});

describe("refactor completion gate", () => {
  it("refuses to complete and names every unapproved behavior, then allows it after approval", async () => {
    const root = await project(
      refactor({
        characterizationSufficient: true,
        changesBehavior: true,
        unapprovedBehaviors: ["src/ledger.ts"]
      })
    );
    const guard = createToolGuard(createRuntime(root));
    const complete = { tool: "hf_complete_task", input: { targetDir: root, taskId: "TASK-0002" } } as const;

    await expect(guard(complete)).rejects.toThrow(/cannot complete because behavior drift is not approved: src\/ledger\.ts/);

    const requested = await hf_request_approval({ targetDir: root, kind: "refactor-behavior-change", resources: ["src/ledger.ts"] });
    await hf_resolve_approval({ targetDir: root, approvalId: requested.approval?.id ?? "", decision: "approved" });

    await expect(guard(complete)).resolves.toBeUndefined();
  });
});

describe("no active change", () => {
  it("keeps the ordinary phase-table behaviour", async () => {
    const implementing = await project(undefined, "IMPLEMENTING");
    await expect(createToolGuard(createRuntime(implementing))(editInvoices)).resolves.toBeUndefined();

    const planning = await project(undefined, "PLAN_CONFIRMED");
    await expect(createToolGuard(createRuntime(planning))(editInvoices)).rejects.toThrow(/Phase: PLANNING/);
  });
});

describe("dependency installation during an active change", () => {
  it("still requires approval while a bugfix is active", async () => {
    const root = await project(bugfix(true));
    const guard = createToolGuard(createRuntime(root));

    await expect(guard({ tool: "bash", input: { command: "npm install left-pad" } })).rejects.toThrow(/dependency/);
  });
});

describe("HyperFlow's own tools", () => {
  it("does not treat an artifact-writing tool as an application-code edit", async () => {
    const root = await project(undefined, "PLAN_CONFIRMED");
    const guard = createToolGuard(createRuntime(root));

    // The planning phase refuses application-code edits. A tool that writes a
    // `.hyperflow/` artifact is the plugin's own surface and must still run,
    // otherwise the workflow cannot advance.
    await expect(guard({ tool: "hyperflow_hf_write_state", input: { targetDir: root, activePlanId: "PLAN-0001" } })).resolves.toBeUndefined();
    await expect(guard({ tool: "hf_write_plan", input: { targetDir: root, title: "A plan" } })).resolves.toBeUndefined();
  });

  it("judges a tool that carries a command as the shell operation it is", async () => {
    const planning = await project(undefined, "PLAN_CONFIRMED");
    await expect(
      createToolGuard(createRuntime(planning))({ tool: "hyperflow_hf_run_tests", input: { targetDir: planning, command: "npm test" } }),
    ).rejects.toThrow(/Phase: PLANNING/);

    const implementing = await project(undefined, "IMPLEMENTING");
    await expect(
      createToolGuard(createRuntime(implementing))({ tool: "hyperflow_hf_run_tests", input: { targetDir: implementing, command: "npm test" } }),
    ).resolves.toBeUndefined();
  });

  it("refuses a HyperFlow tool that carries a deployment command in every phase", async () => {
    const implementing = await project(undefined, "IMPLEMENTING");
    const guard = createToolGuard(createRuntime(implementing));

    await expect(
      guard({ tool: "hyperflow_hf_run_tests", input: { targetDir: implementing, command: "npm publish --access public" } }),
    ).rejects.toThrow(/deploy/i);
  });
});
