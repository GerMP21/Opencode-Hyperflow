import { type WorkflowPhase } from "./index.js";

const illegalTransitions = new Set<string>([
  "SPEC_DRAFTED->IMPLEMENTING",
  "PLAN_DRAFTED->SHIP_READY",
  "PLAN_REJECTED->TASKS_READY",
  "IMPLEMENTING->SHIP_READY",
  "BLOCKED->SHIP_READY",
  "STACK_UNKNOWN->PLAN_DRAFTED"
]);

export function isLegalPhaseTransition(from: WorkflowPhase, to: WorkflowPhase): boolean {
  if (from === to) {
    return true;
  }

  return !illegalTransitions.has(`${from}->${to}`);
}

export function assertLegalPhaseTransition(from: WorkflowPhase, to: WorkflowPhase): void {
  if (!isLegalPhaseTransition(from, to)) {
    throw new Error(`Illegal phase transition: ${from} -> ${to}`);
  }
}

export function illegalPhaseTransitions(): readonly string[] {
  return [...illegalTransitions].map((transition) => transition.replace("->", " -> "));
}
