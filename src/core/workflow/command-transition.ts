import { ArtifactRepository } from "../artifacts/index.js";
import { type State, type WorkflowPhase } from "../schemas/index.js";
import {
  WorkflowKernel,
  type WorkflowBlocker,
  type WorkflowCheckResult,
  type WorkflowCommandRequest
} from "./index.js";

/**
 * Command-facing helpers for kernel-mediated phase changes.
 *
 * A command never writes `state.phase` itself. It asks the kernel first with
 * `checkPhaseTransition` (read-only preflight), performs its artifact work, and
 * then calls `requestPhaseTransition` to advance. When the kernel refuses, the
 * refusal is returned as blockers instead of being thrown at the caller.
 */

export interface CommandTransitionResult {
  ok: boolean;
  phaseBefore: WorkflowPhase;
  phaseAfter: WorkflowPhase;
  state: State | null;
  blockers: WorkflowBlocker[];
}

export function kernelFor(root: string): WorkflowKernel {
  return new WorkflowKernel(root, { repository: new ArtifactRepository(root) });
}

/** Read-only preflight. Writes nothing; reports illegal transitions as blockers. */
export async function checkPhaseTransition(root: string, request: WorkflowCommandRequest): Promise<WorkflowCheckResult> {
  return kernelFor(root).check(request);
}

/**
 * Requests the transition through `kernel.execute`. A thrown illegal
 * transition is converted into an `ILLEGAL_PHASE_TRANSITION` blocker so
 * commands can report it rather than crash.
 */
export async function requestPhaseTransition(
  root: string,
  request: WorkflowCommandRequest,
  update?: (state: State) => { state: State } | Promise<{ state: State }>
): Promise<CommandTransitionResult> {
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  if (state === null) {
    return {
      ok: false,
      phaseBefore: "EMPTY",
      phaseAfter: "EMPTY",
      state: null,
      blockers: [{ code: "STATE_MISSING", message: "HyperFlow is not initialized: missing .hyperflow/state.json." }]
    };
  }

  try {
    const result = await kernelFor(root).execute(request, update);
    return {
      ok: result.ok,
      phaseBefore: result.phaseBefore,
      phaseAfter: result.phaseAfter,
      state: result.state,
      blockers: result.blockers
    };
  } catch (error) {
    return {
      ok: false,
      phaseBefore: state.phase,
      phaseAfter: state.phase,
      state,
      blockers: [
        {
          code: "ILLEGAL_PHASE_TRANSITION",
          message: error instanceof Error ? error.message : String(error)
        }
      ]
    };
  }
}
