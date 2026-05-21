import { type WorkflowPhase } from "../../schemas/index.js";

export interface RouteDecision {
  decision: "proceed" | "block" | "request-clarification";
  nextCommand: string | null;
  reason: string;
}

export class RouterPlugin {
  route(phase: WorkflowPhase, nextCommand: string | null): RouteDecision {
    if (phase === "BLOCKED") return { decision: "request-clarification", nextCommand: "hf-clarify", reason: "Workflow is blocked." };
    return { decision: "proceed", nextCommand, reason: "Route is allowed." };
  }
}
