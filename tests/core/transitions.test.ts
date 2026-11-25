import { describe, expect, it } from "vitest";

import { workflowPhases, type WorkflowPhase } from "../../src/core/schemas/index.js";
import {
  LEGAL_TRANSITIONS,
  illegalPhaseTransitions,
  isLegalPhaseTransition,
  legalSourcesFor
} from "../../src/core/schemas/transitions.js";

/** The journey the phase-model test walks, in order. */
const JOURNEY: readonly WorkflowPhase[] = [
  "EMPTY",
  "INITIALIZED",
  "STACK_UNKNOWN",
  "STACK_SELECTED",
  "PRD_CAPTURED",
  "PRD_ATOMIZED",
  "SPEC_DRAFTED",
  "SPEC_BLOCKED",
  "SPEC_CONFIRMED",
  "PLAN_DRAFTED",
  "PLAN_REJECTED",
  "PLAN_CONFIRMED",
  "TASKS_READY",
  "TEST_STRATEGY_READY",
  "IMPLEMENTING",
  "IMPLEMENTED",
  "VERIFYING",
  "VERIFIED",
  "SHIP_READY",
  "HANDOFF_READY",
  "BLOCKED"
];

const PROHIBITED: ReadonlyArray<[WorkflowPhase, WorkflowPhase]> = [
  ["SPEC_DRAFTED", "IMPLEMENTING"],
  ["PLAN_DRAFTED", "SHIP_READY"],
  ["PLAN_REJECTED", "TASKS_READY"],
  ["IMPLEMENTING", "SHIP_READY"],
  ["BLOCKED", "SHIP_READY"],
  ["STACK_UNKNOWN", "PLAN_DRAFTED"]
];

describe("legal transition table", () => {
  it("covers every phase and only real phases", () => {
    expect(Object.keys(LEGAL_TRANSITIONS).sort()).toEqual([...workflowPhases].sort());
    for (const phase of workflowPhases) {
      expect(legalSourcesFor(phase).length, `${phase} has a predecessor set`).toBeGreaterThan(0);
      for (const source of legalSourcesFor(phase)) {
        expect(workflowPhases, `${source} is a real phase`).toContain(source);
      }
    }
  });

  it("permits every step of the canonical journey", () => {
    for (let index = 1; index < JOURNEY.length; index += 1) {
      const from = JOURNEY[index - 1] as WorkflowPhase;
      const to = JOURNEY[index] as WorkflowPhase;
      expect(isLegalPhaseTransition(from, to), `${from} -> ${to}`).toBe(true);
    }
  });

  it("permits identity transitions for idempotent re-runs", () => {
    for (const phase of workflowPhases) {
      expect(isLegalPhaseTransition(phase, phase), phase).toBe(true);
    }
  });

  it("refuses every prohibited pair", () => {
    for (const [from, to] of PROHIBITED) {
      expect(isLegalPhaseTransition(from, to), `${from} -> ${to}`).toBe(false);
    }
  });

  it("refuses a pair that is merely absent, not named as prohibited", () => {
    expect(isLegalPhaseTransition("EMPTY", "HANDOFF_READY")).toBe(false);
    expect(isLegalPhaseTransition("VERIFYING", "PLAN_CONFIRMED")).toBe(false);
    expect(isLegalPhaseTransition("HANDOFF_READY", "SPEC_CONFIRMED")).toBe(false);
    expect(isLegalPhaseTransition("SPEC_DRAFTED", "TASKS_READY")).toBe(false);
  });

  it("keeps release reachable only through verification", () => {
    // The table admits the attempt from a phase the entry rule must reject, but
    // it never admits the three hard-prohibited sources.
    for (const source of ["PLAN_DRAFTED", "IMPLEMENTING", "BLOCKED"] as WorkflowPhase[]) {
      expect(isLegalPhaseTransition(source, "SHIP_READY"), `${source} -> SHIP_READY`).toBe(false);
    }
    expect(isLegalPhaseTransition("VERIFIED", "SHIP_READY")).toBe(true);
    expect(isLegalPhaseTransition("BLOCKED", "HANDOFF_READY")).toBe(false);
    expect(isLegalPhaseTransition("BLOCKED", "VERIFIED")).toBe(true);
  });

  it("derives the refused list from the table", () => {
    const refused = illegalPhaseTransitions();
    expect(refused).toContain("EMPTY -> HANDOFF_READY");
    expect(refused).toContain("IMPLEMENTING -> SHIP_READY");
    expect(refused).not.toContain("VERIFIED -> SHIP_READY");
    expect(refused).toHaveLength(workflowPhases.length * (workflowPhases.length - 1) - countLegalNonIdentity());
  });
});

function countLegalNonIdentity(): number {
  let count = 0;
  for (const target of workflowPhases) {
    for (const source of legalSourcesFor(target)) {
      if (source !== target) count += 1;
    }
  }
  return count;
}
