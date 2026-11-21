import { type ArtifactRepository } from "../artifacts/index.js";
import { assertLegalPhaseTransition, isLegalPhaseTransition } from "../schemas/transitions.js";
import { createInitialState, type State, type WorkflowPhase } from "../schemas/index.js";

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
        blockers: [{ code: "ILLEGAL_PHASE_TRANSITION", message: `Illegal phase transition: ${phaseBefore} -> ${request.targetPhase}` }]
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
    const nextState: State = {
      ...updated.state,
      phase: request.targetPhase,
      currentTaskId: request.targetPhase === "IMPLEMENTING" && request.taskId !== undefined ? request.taskId : updated.state.currentTaskId,
      updatedAt: new Date().toISOString()
    };
    await this.options.repository.writeState(nextState);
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
