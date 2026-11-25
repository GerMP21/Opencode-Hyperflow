import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState, type State, type WorkflowPhase } from "../../src/core/schemas/index.js";
import { checkPhaseTransition } from "../../src/core/workflow/command-transition.js";
import {
  buildCommandRegistry,
  findCommandEntry,
  preflightCommand,
  type CommandEntry
} from "../../src/plugin/command-registry.js";

/**
 * The command-by-phase matrix.
 *
 * The regression this guards: a command with no target phase used to inherit
 * `state.phase`, so in `IMPLEMENTING` the kernel added `TASK_REQUIRED` to every
 * read-only command. The matrix asserts inspecting commands pass there, an
 * advancing command still supplies a task id, and a command outside its
 * declared phase names the phases it accepts.
 */

const roots: string[] = [];
const now = "2026-01-01T00:00:00.000Z";

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function project(phase: WorkflowPhase, currentTaskId: string | null = null): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-preflight-"));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  const base: State = createInitialState("preflight", now);
  await repository.writeState({
    ...base,
    phase,
    project: { ...base.project, root, stackStatus: "selected" },
    approvals: { ...base.approvals, specsApproved: true, planApproved: true },
    currentTaskId
  });
  return root;
}

function entry(name: string): CommandEntry {
  const found = findCommandEntry(buildCommandRegistry(), name);
  if (found === undefined) throw new Error(`No entry for ${name}`);
  return found;
}

describe("preflight command modes", () => {
  it.each([
    "hf-status",
    "hf-next",
    "hf-review",
    "hf-fuzz",
    "hf-ablate",
    "hf-bugfix",
    "hf-refactor"
  ])("runs inspecting command %s in IMPLEMENTING without a task", async (name) => {
    const root = await project("IMPLEMENTING");

    const outcome = await preflightCommand(root, entry(name));

    expect(outcome.ok).toBe(true);
    expect(outcome.blockers).toEqual([]);
    expect(outcome.phaseAfter).toBe("IMPLEMENTING");
  });

  it("does not require a task for an inspecting command with no current task", async () => {
    const root = await project("IMPLEMENTING", null);

    const outcome = await preflightCommand(root, entry("hf-status"));

    expect(outcome.ok).toBe(true);
    expect(outcome.blockers.map((blocker) => blocker.code)).not.toContain("TASK_REQUIRED");
  });

  it("supplies a task id for an advancing command", async () => {
    const root = await project("TEST_STRATEGY_READY", null);

    const outcome = await preflightCommand(root, entry("hf-implement"));

    expect(outcome.ok).toBe(true);
    expect(outcome.blockers.map((blocker) => blocker.code)).not.toContain("TASK_REQUIRED");
  });

  it("keeps the kernel task rule for a caller that supplies no task", async () => {
    const root = await project("TEST_STRATEGY_READY", null);

    const outcome = await checkPhaseTransition(root, {
      command: "test",
      targetPhase: "IMPLEMENTING",
      operations: ["edit-app-code"]
    });

    expect(outcome.blockers.map((blocker) => blocker.code)).toContain("TASK_REQUIRED");
  });

  it("refuses a command outside its declared phases and names the accepted set", async () => {
    const root = await project("IMPLEMENTING");

    const outcome = await preflightCommand(root, entry("hf-verify"));

    expect(outcome.ok).toBe(false);
    expect(outcome.blockers[0]?.code).toBe("PHASE_NOT_ALLOWED");
    expect(outcome.blockers[0]?.message).toContain("IMPLEMENTED");
    expect(outcome.blockers[0]?.message).toContain("VERIFYING");
    expect(outcome.blockers[0]?.message).toContain("IMPLEMENTING");
  });

  it("allows /hf-verify from IMPLEMENTED, where the kernel accepts VERIFIED", async () => {
    const root = await project("IMPLEMENTED");

    const outcome = await preflightCommand(root, entry("hf-verify"));

    expect(outcome.ok).toBe(true);
  });

  it("names the accepted phases for a planning command invoked too early", async () => {
    const root = await project("EMPTY");

    const outcome = await preflightCommand(root, entry("hf-plan"));

    expect(outcome.ok).toBe(false);
    expect(outcome.blockers[0]?.code).toBe("PHASE_NOT_ALLOWED");
    expect(outcome.blockers[0]?.message).toContain("SPEC_CONFIRMED");
  });
});
