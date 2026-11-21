import { checkPhaseTransition, requestPhaseTransition } from "../../core/workflow/command-transition.js";
import { hf_handoff } from "../../tools/handoff.js";
import { rootOf } from "./shared.js";

export interface HandoffCommandOptions {
  target: string;
  summary?: string;
  status?: "completed" | "blocked" | "in_progress";
  nextAction?: string | null;
  json?: boolean;
}

/**
 * `/hf-handoff` — writes the handoff summary and moves the project to
 * HANDOFF_READY through the kernel.
 */
export async function runHandoffCommand(options: HandoffCommandOptions) {
  const root = rootOf(options.target);
  const wanted = { command: "hf-handoff", targetPhase: "HANDOFF_READY" as const, operations: ["read", "edit-hyperflow"] };

  const preflight = await checkPhaseTransition(root, wanted);
  if (!preflight.ok) {
    return { ok: false, command: "hf-handoff" as const, handoff: null, blockers: preflight.blockers, kernel: { phaseAfter: preflight.phaseAfter, state: null } };
  }

  const handoff = await hf_handoff({
    targetDir: root,
    status: options.status ?? "completed",
    summary: options.summary ?? "Workflow reached handoff readiness.",
    nextAction: options.nextAction ?? null
  });

  const transition = await requestPhaseTransition(root, wanted, (state) => ({ state }));
  return {
    ok: transition.ok,
    command: "hf-handoff" as const,
    handoff,
    blockers: transition.blockers,
    kernel: { phaseAfter: transition.phaseAfter, state: transition.state }
  };
}
