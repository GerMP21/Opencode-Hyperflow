import { type ArtifactRepository } from "../artifacts/index.js";
import { assertLegalPhaseTransition, isLegalPhaseTransition, legalSourcesFor } from "../schemas/transitions.js";
import { createInitialState, type ActiveChange, type State, type WorkflowPhase } from "../schemas/index.js";

export type WorkflowOperation = "read" | "edit-hyperflow" | "edit-app-code" | "dependency-install" | string;

export interface WorkflowCommandRequest {
  command: string;
  targetPhase: WorkflowPhase;
  operations: WorkflowOperation[];
  artifactsChanged?: Array<{ path: string; action: string }>;
  taskId?: string | null;
}

export interface WorkflowBlocker {
  code: string;
  message: string;
}

export interface WorkflowKernelResult {
  ok: boolean;
  command: string;
  phaseBefore: WorkflowPhase;
  phaseAfter: WorkflowPhase;
  state: State;
  blockers: WorkflowBlocker[];
}

export interface WorkflowKernelOptions {
  repository: ArtifactRepository;
}

export interface WorkflowCheckResult {
  ok: boolean;
  phaseBefore: WorkflowPhase;
  phaseAfter: WorkflowPhase;
  blockers: WorkflowBlocker[];
}

/** Phases that may only be entered from a named set, with the legal next action when refused. */
const PHASE_ENTRY: Partial<Record<WorkflowPhase, { from: readonly WorkflowPhase[]; next: string }>> = {
  VERIFIED: { from: ["IMPLEMENTED", "VERIFYING", "VERIFIED"], next: "Implement the tasks with /hf-implement or /hf-loop, then run /hf-verify." },
  SHIP_READY: { from: ["VERIFIED", "SHIP_READY"], next: "Run /hf-verify until every required gate passes, then /hf-ship." }
};

export class WorkflowKernel {
  constructor(readonly rootDir: string, private readonly options: WorkflowKernelOptions) {}

  /**
   * Evaluates a request's legality and preconditions WITHOUT writing any state.
   * Returns the same blockers `execute` would return, plus the phase the request
   * would move to. Used by the plugin's command registry to refuse a command
   * before the model is engaged.
   */
  async check(request: WorkflowCommandRequest): Promise<WorkflowCheckResult> {
    const state = await this.options.repository.readState();
    if (state === null) {
      return {
        ok: false,
        phaseBefore: "EMPTY",
        phaseAfter: "EMPTY",
        blockers: [{ code: "STATE_MISSING", message: "HyperFlow is not initialized: missing .hyperflow/state.json." }]
      };
    }

    const phaseBefore = state.phase;
    if (!isLegalPhaseTransition(phaseBefore, request.targetPhase)) {
      return {
        ok: false,
        phaseBefore,
        phaseAfter: phaseBefore,
        blockers: [{
          code: "ILLEGAL_PHASE_TRANSITION",
          message:
            `Illegal phase transition: ${phaseBefore} -> ${request.targetPhase}. ` +
            `${request.targetPhase} can only be reached from ${legalSourcesFor(request.targetPhase).join(" or ")}.`
        }]
      };
    }

    const blockers = this.blockersFor(state, request);
    return { ok: blockers.length === 0, phaseBefore, phaseAfter: blockers.length === 0 ? request.targetPhase : phaseBefore, blockers };
  }

  /**
   * Creates the initial state file. Bootstrap is the one phase write that has
   * no prior state to transition from, so it lives in the kernel: commands
   * call it instead of writing `state.phase` themselves.
   */
  async bootstrap(projectName: string, targetPhase: WorkflowPhase = "EMPTY"): Promise<WorkflowKernelResult> {
    const existing = await this.options.repository.readState();
    if (existing !== null) {
      throw new Error("HyperFlow is already initialized: .hyperflow/state.json exists.");
    }
    const now = new Date().toISOString();
    const state: State = {
      ...createInitialState(projectName, now),
      phase: targetPhase,
      updatedAt: now
    };
    await this.options.repository.writeState(state);
    await this.audit("workflow.kernel.bootstrap", targetPhase, {
      command: "bootstrap",
      phaseBefore: "EMPTY",
      phaseAfter: targetPhase,
      telemetry: "local-only"
    });
    return { ok: true, command: "bootstrap", phaseBefore: "EMPTY", phaseAfter: targetPhase, state, blockers: [] };
  }

  async execute(request: WorkflowCommandRequest, update?: (state: State) => { state: State } | Promise<{ state: State }>): Promise<WorkflowKernelResult> {
    const state = await this.options.repository.readState();
    if (state === null) throw new Error("HyperFlow is not initialized: missing .hyperflow/state.json.");
    const phaseBefore = state.phase;
    assertLegalPhaseTransition(phaseBefore, request.targetPhase);

    const blockers = this.blockersFor(state, request);
    if (blockers.length > 0) {
      await this.audit("workflow.command.blocked", phaseBefore, { command: request.command, phaseBefore, phaseAfter: phaseBefore, blockers, telemetry: "local-only" });
      return { ok: false, command: request.command, phaseBefore, phaseAfter: phaseBefore, state, blockers };
    }

    const updated = update === undefined ? { state } : await update(state);
    const active = updated.state.activeChange;

    // A refactor with drift that no approval covers must not reach completion.
    // The refusal names each uncovered behaviour and leaves the active change
    // in place so the approval can be recorded and the completion retried.
    if (active !== undefined && active.mode === "refactor" && request.targetPhase === "IMPLEMENTED" && hasUnapprovedRefactorDrift(active, updated.state)) {
      const blockers: WorkflowBlocker[] = [
        {
          code: "REFACTOR_DRIFT_UNAPPROVED",
          message:
            `Refactor ${active.specId} cannot complete: behavior drift is not covered by a refactor-behavior-change approval: ` +
            `${(active.precondition.unapprovedBehaviors ?? []).join(", ")}. Record an approval naming each changed behavior.`
        }
      ];
      await this.audit("workflow.command.blocked", phaseBefore, { command: request.command, phaseBefore, phaseAfter: phaseBefore, blockers, telemetry: "local-only" });
      await this.audit(`${active.mode}.completion.blocked`, phaseBefore, {
        specId: active.specId,
        taskId: active.taskId,
        unapprovedBehaviors: active.precondition.unapprovedBehaviors ?? [],
        blockers: blockers.map((blocker) => blocker.code),
        telemetry: "local-only"
      });
      return { ok: false, command: request.command, phaseBefore, phaseAfter: phaseBefore, state, blockers };
    }

    // Completion and blocking of an active change are the workflow's outcome.
    // It is recorded in the audit trail and counted in its own metric, never
    // folded into ordinary task completion. A blocked run is not a success.
    const outcome = active === undefined ? null : changeOutcome(request.targetPhase);
    const sourceState = active !== undefined && outcome !== null ? applyChangeOutcome(updated.state, active, outcome) : updated.state;

    const nextState: State = {
      ...sourceState,
      phase: request.targetPhase,
      currentTaskId: request.targetPhase === "IMPLEMENTING" && request.taskId !== undefined ? request.taskId : sourceState.currentTaskId,
      updatedAt: new Date().toISOString()
    };
    await this.options.repository.writeState(nextState);

    if (outcome !== null && active !== undefined) {
      await this.audit(`${active.mode}.${outcome}`, request.targetPhase, {
        specId: active.specId,
        taskId: active.taskId,
        mode: active.mode,
        outcome,
        approvedBehaviors: active.precondition.approvedBehaviors ?? [],
        unapprovedBehaviors: active.precondition.unapprovedBehaviors ?? [],
        telemetry: "local-only"
      });
    }

    await this.audit("workflow.command.completed", request.targetPhase, {
      command: request.command,
      phaseBefore,
      phaseAfter: request.targetPhase,
      operations: request.operations,
      artifactsChanged: request.artifactsChanged ?? [],
      telemetry: "local-only"
    });
    return { ok: true, command: request.command, phaseBefore, phaseAfter: request.targetPhase, state: nextState, blockers: [] };
  }

  private blockersFor(state: State, request: WorkflowCommandRequest): WorkflowBlocker[] {
    const blockers: WorkflowBlocker[] = [];
    if (request.targetPhase === "IMPLEMENTING") {
      if (state.project.stackStatus === "unknown") blockers.push({ code: "STACK_SELECTION_REQUIRED", message: "Select a project stack before implementation." });
      if (!state.approvals.specsApproved) blockers.push({ code: "SPECS_APPROVAL_REQUIRED", message: "Approve specs before implementation." });
      if (!state.approvals.planApproved) blockers.push({ code: "PLAN_APPROVAL_REQUIRED", message: "Approve the active plan before implementation." });
      if (state.phase !== "TEST_STRATEGY_READY" && state.phase !== "IMPLEMENTING") blockers.push({ code: "PHASE_PRECONDITION_FAILED", message: `Implementation requires TEST_STRATEGY_READY, got ${state.phase}.` });
      if (request.taskId === undefined || request.taskId === null) blockers.push({ code: "TASK_REQUIRED", message: "Implementation requires a task id." });
      if (request.operations.includes("dependency-install") && !state.approvals.dependenciesApproved.includes(request.taskId ?? "")) blockers.push({ code: "APPROVAL_REQUIRED", message: "Dependency installation requires approval." });
    }
    // The two release-critical phases have an explicit entry set. The
    // transition table only names forbidden pairs, so without this a project
    // could be verified before anything was implemented, or shipped before it
    // was verified.
    const entry = PHASE_ENTRY[request.targetPhase];
    if (entry !== undefined && !entry.from.includes(state.phase)) {
      blockers.push({
        code: "PHASE_PRECONDITION_FAILED",
        message: `${request.targetPhase} can only be reached from ${entry.from.join(" or ")}; the project is in ${state.phase}. ${entry.next}`
      });
    }
    return blockers;
  }

  private async audit(event: string, phase: WorkflowPhase, details: Record<string, unknown>): Promise<void> {
    await this.options.repository.appendAuditEvent({
      id: `AUD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      runId: null,
      event,
      phase,
      occurredAt: new Date().toISOString(),
      actor: "system",
      details
    });
  }
}

/** A workflow's terminal transition, when the request is one. */
function changeOutcome(targetPhase: WorkflowPhase): "completed" | "blocked" | null {
  if (targetPhase === "IMPLEMENTED") return "completed";
  if (targetPhase === "BLOCKED") return "blocked";
  return null;
}

/**
 * True when a refactor recorded unapproved drift and no approved
 * `refactor-behavior-change` grant exists yet. The per-behaviour coverage is
 * enforced by the tool guard; the kernel only needs to know whether any grant
 * has cleared the drift before it may count the run as completed.
 */
function hasUnapprovedRefactorDrift(active: ActiveChange, state: State): boolean {
  const unapproved = active.precondition.unapprovedBehaviors ?? [];
  if (unapproved.length === 0) return false;
  return !state.approvals.records.some((record) => record.kind === "refactor-behavior-change" && record.status === "approved");
}

/**
 * Clears the active change and, for a completed run, increments the workflow's
 * own metric. A blocked run is recorded as such and is never counted as a
 * completed change.
 */
function applyChangeOutcome(state: State, active: ActiveChange, outcome: "completed" | "blocked"): State {
  const next: State = { ...state };
  delete next.activeChange;
  if (outcome === "completed") {
    next.metrics =
      active.mode === "bugfix"
        ? { ...state.metrics, bugfixesCompleted: (state.metrics.bugfixesCompleted ?? 0) + 1 }
        : { ...state.metrics, refactorsCompleted: (state.metrics.refactorsCompleted ?? 0) + 1 };
  }
  return next;
}
