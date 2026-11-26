import { permissionPhaseFor } from "../permissions.js";
import type { State } from "../schemas/index.js";

/**
 * Approval invalidation for project specifications.
 *
 * An approval is granted for a specific specification set and a plan that
 * covers it. When a project specification is added or changed after approval,
 * both flags describe content that no longer exists, so both are cleared. The
 * change workflows (`SPEC-BUG-*`, `SPEC-REFACTOR-*`) are exempt because their
 * commands own the approval for the change they create.
 */

/** Clears the plan approval when a decision changes the plan assumptions. */
export function invalidatePlanApprovalForDecisionChange(state: State): State {
  if (!state.approvals.planApproved) return state;
  return {
    ...state,
    approvals: { ...state.approvals, planApproved: false },
    updatedAt: new Date().toISOString()
  };
}

/** Clears the spec and plan approvals, leaving every other approval untouched. */
export function invalidateApprovalsForProjectSpecChange(state: State): State {
  if (!state.approvals.specsApproved && !state.approvals.planApproved) return state;
  return {
    ...state,
    approvals: { ...state.approvals, specsApproved: false, planApproved: false },
    updatedAt: new Date().toISOString()
  };
}

/**
 * Returns a refusal message when the current phase does not own project
 * specification changes, or null when the write is allowed.
 */
export function projectSpecWriteRefusal(state: State): string | null {
  const permissionPhase = permissionPhaseFor(state.phase);
  if (permissionPhase === "PRD_INGESTION" || permissionPhase === "SPEC") return null;
  return (
    `Cannot write a project specification in ${state.phase}: specifications change in the PRD-ingestion and spec phases, ` +
    `not ${permissionPhase}. Re-run the specification step from its own phase.`
  );
}
