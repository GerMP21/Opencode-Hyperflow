import { type ArtifactRepository } from "../artifacts/index.js";
import { assertLegalPhaseTransition } from "../schemas/transitions.js";
import { type State, type WorkflowPhase } from "../schemas/index.js";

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

export class WorkflowKernel {
  constructor(readonly rootDir: string, private readonly options: WorkflowKernelOptions) {}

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
