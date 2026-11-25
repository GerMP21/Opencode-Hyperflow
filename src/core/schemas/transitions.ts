import { workflowPhases, type WorkflowPhase } from "./index.js";

/**
 * The legal transition table.
 *
 * Keyed by the target phase, each entry lists the phases that may attempt it.
 * A pair that is not listed is refused before any precondition is evaluated, so
 * a phase cannot be reached by omission.
 *
 * Three targets are deliberately wide because a second, finer gate owns their
 * refusal and must be able to name the missing condition:
 * - `IMPLEMENTING` accepts any source except `SPEC_DRAFTED`; the implementation
 *   preconditions then report the missing stack, approvals, or task.
 * - `VERIFIED` and `SHIP_READY` accept any source that is not hard-prohibited;
 *   the phase-entry rule then reports which phase the project must come from.
 *
 * `EMPTY` is listed as a source for the phases a command can begin from:
 * a fresh project may enter the workflow at any command's own entry phase.
 *
 * `INITIALIZED` and `BLOCKED` are enterable from every phase: a full reset
 * returns the project to its initial state, and a failing command or spent
 * repair budget records the block in place. `BLOCKED` may recover to any phase
 * except `SHIP_READY` and `HANDOFF_READY`, because release must still pass
 * through `VERIFIED → SHIP_READY`.
 */
export const LEGAL_TRANSITIONS: Readonly<Record<WorkflowPhase, readonly WorkflowPhase[]>> = {
  EMPTY: ["EMPTY"],
  INITIALIZED: [...workflowPhases],
  STACK_UNKNOWN: ["EMPTY", "INITIALIZED", "STACK_UNKNOWN"],
  STACK_SELECTED: ["EMPTY", "INITIALIZED", "STACK_UNKNOWN", "STACK_SELECTED"],
  PRD_CAPTURED: ["EMPTY", "INITIALIZED", "STACK_UNKNOWN", "STACK_SELECTED", "PRD_CAPTURED", "PRD_ATOMIZED", "SPEC_DRAFTED", "SPEC_BLOCKED", "SPEC_CONFIRMED"],
  PRD_ATOMIZED: ["EMPTY", "PRD_CAPTURED", "PRD_ATOMIZED"],
  SPEC_DRAFTED: ["EMPTY", "INITIALIZED", "STACK_UNKNOWN", "STACK_SELECTED", "PRD_CAPTURED", "PRD_ATOMIZED", "SPEC_DRAFTED"],
  SPEC_BLOCKED: ["EMPTY", "INITIALIZED", "STACK_UNKNOWN", "STACK_SELECTED", "PRD_CAPTURED", "PRD_ATOMIZED", "SPEC_DRAFTED", "SPEC_BLOCKED"],
  SPEC_CONFIRMED: ["EMPTY", "STACK_UNKNOWN", "PRD_ATOMIZED", "SPEC_DRAFTED", "SPEC_BLOCKED", "SPEC_CONFIRMED"],
  PLAN_DRAFTED: ["EMPTY", "SPEC_CONFIRMED", "PLAN_DRAFTED", "PLAN_REJECTED", "PLAN_CONFIRMED"],
  PLAN_REJECTED: ["EMPTY", "PLAN_DRAFTED", "PLAN_CONFIRMED", "PLAN_REJECTED"],
  PLAN_CONFIRMED: ["EMPTY", "PLAN_DRAFTED", "PLAN_REJECTED", "PLAN_CONFIRMED"],
  TASKS_READY: ["EMPTY", "PLAN_CONFIRMED", "TASKS_READY"],
  TEST_STRATEGY_READY: ["EMPTY", "TASKS_READY", "TEST_STRATEGY_READY"],
  IMPLEMENTING: [
    "EMPTY",
    "INITIALIZED",
    "STACK_UNKNOWN",
    "STACK_SELECTED",
    "PRD_CAPTURED",
    "PRD_ATOMIZED",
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
  ],
  IMPLEMENTED: ["IMPLEMENTING", "IMPLEMENTED"],
  VERIFYING: ["IMPLEMENTED", "VERIFYING", "VERIFIED"],
  VERIFIED: [...workflowPhases],
  SHIP_READY: [
    "EMPTY",
    "INITIALIZED",
    "STACK_UNKNOWN",
    "STACK_SELECTED",
    "PRD_CAPTURED",
    "PRD_ATOMIZED",
    "SPEC_DRAFTED",
    "SPEC_BLOCKED",
    "SPEC_CONFIRMED",
    "PLAN_REJECTED",
    "PLAN_CONFIRMED",
    "TASKS_READY",
    "TEST_STRATEGY_READY",
    "IMPLEMENTED",
    "VERIFYING",
    "VERIFIED",
    "SHIP_READY",
    "HANDOFF_READY"
  ],
  HANDOFF_READY: ["SHIP_READY", "HANDOFF_READY"],
  BLOCKED: [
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
    "HANDOFF_READY",
    "BLOCKED"
  ]
};

/** The phases that may attempt `target`, in workflow order. */
export function legalSourcesFor(target: WorkflowPhase): readonly WorkflowPhase[] {
  return LEGAL_TRANSITIONS[target];
}

export function isLegalPhaseTransition(from: WorkflowPhase, to: WorkflowPhase): boolean {
  return LEGAL_TRANSITIONS[to].includes(from);
}

export function assertLegalPhaseTransition(from: WorkflowPhase, to: WorkflowPhase): void {
  if (!isLegalPhaseTransition(from, to)) {
    throw new Error(`Illegal phase transition: ${from} -> ${to}`);
  }
}

/** Every ordered pair the table refuses, identity excluded. */
export function illegalPhaseTransitions(): readonly string[] {
  const pairs: string[] = [];
  for (const target of workflowPhases) {
    for (const source of workflowPhases) {
      if (source === target) continue;
      if (!LEGAL_TRANSITIONS[target].includes(source)) pairs.push(`${source} -> ${target}`);
    }
  }
  return pairs;
}
