import { ArtifactRepository } from "../core/artifacts/index.js";
import { type DefaultAgentOrchestrator } from "../core/agents/index.js";
import { type WorkflowPhase } from "../core/schemas/index.js";
import { isLegalPhaseTransition } from "../core/schemas/transitions.js";
import { type RouterPlugin } from "../core/workflow/plugins/router.js";

export interface HyperConductorOptions { rootDir: string; orchestrator: DefaultAgentOrchestrator; router: RouterPlugin }

export class HyperConductor {
  readonly agentId = "hyper-conductor";
  private readonly repository: ArtifactRepository;

  constructor(private readonly options: HyperConductorOptions) {
    this.repository = new ArtifactRepository(options.rootDir);
  }

  async orchestrate(command: string) {
    const state = await this.repository.readState();
    if (state === null) throw new Error("HyperFlow is not initialized");
    if (command === "hf-loop") {
      const nextCommand = this.recommendNextCommand(state.phase);
      const decision = this.options.router.route(state.phase, nextCommand);
      return { ok: decision.decision === "proceed", agentId: this.agentId, command, decision };
    }
    const targetPhase = commandTargetPhase(command);
    if (targetPhase !== null && !isLegalPhaseTransition(state.phase, targetPhase)) {
      return { ok: false, agentId: this.agentId, command, decision: { decision: "block" as const, nextCommand: this.recommendNextCommand(state.phase), reason: `Illegal phase transition: ${state.phase} -> ${targetPhase}` } };
    }
    if (command === "hf-ship" && Object.values(state.gates).some((status) => status === "failed")) {
      return { ok: false, agentId: this.agentId, command, decision: { decision: "block" as const, nextCommand: "hf-verify", reason: "Quality gates are failing." } };
    }
    if (state.project.stackStatus === "unknown" && command === "hf-plan") {
      return { ok: false, agentId: this.agentId, command, decision: { decision: "block" as const, nextCommand: this.recommendNextCommand(state.phase), reason: "Project stack is unknown." } };
    }
    const nextCommand = this.recommendNextCommand(state.phase);
    return { ok: true, agentId: this.agentId, command, decision: { decision: "proceed" as const, nextCommand, reason: "Workflow may proceed." } };
  }

  recommendNextCommand(phase: WorkflowPhase | "EMPTY"): string | null {
    const map: Record<string, string> = { EMPTY: "hf-init", INITIALIZED: "hf-load-prd", STACK_SELECTED: "hf-load-prd", PRD_ATOMIZED: "hf-plan", SPEC_CONFIRMED: "hf-plan", PLAN_CONFIRMED: "hf-tasks", TASKS_READY: "hf-testmap", TEST_STRATEGY_READY: "hf-implement", IMPLEMENTED: "hf-verify", VERIFIED: "hf-review", SHIP_READY: "hf-ship", HANDOFF_READY: "hf-handoff" };
    if (phase === "BLOCKED") return null;
    return map[phase] ?? null;
  }
}

function commandTargetPhase(command: string): WorkflowPhase | null {
  const map: Record<string, WorkflowPhase> = { "hf-init": "INITIALIZED", "hf-load-prd": "PRD_ATOMIZED", "hf-spec": "SPEC_DRAFTED", "hf-plan": "PLAN_CONFIRMED", "hf-tasks": "TASKS_READY", "hf-testmap": "TEST_STRATEGY_READY", "hf-implement": "IMPLEMENTING", "hf-verify": "VERIFIED", "hf-review": "SHIP_READY", "hf-ship": "HANDOFF_READY" };
  return map[command] ?? null;
}
