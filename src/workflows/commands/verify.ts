import { requestPhaseTransition } from "../../core/workflow/command-transition.js";
import { hf_handoff } from "../../tools/handoff.js";
import { hf_verify_project } from "../../tools/testing.js";
import { runReviewCommand } from "./review.js";
import { rootOf } from "./shared.js";

export async function runVerifyCommand(options: { target: string; json?: boolean }) {
  const root = rootOf(options.target);
  const verification = await hf_verify_project({ targetDir: root });
  const review = await runReviewCommand({ target: root });
  const handoff = await hf_handoff({ targetDir: root, status: verification.ok ? "completed" : "blocked", summary: "Verification completed with recorded quality-gate evidence.", evidencePath: verification.path, nextAction: verification.ok ? "Run hf-review." : "Address setup-required or failed quality gates, then rerun hf-verify." });

  const targetPhase = verification.ok ? "VERIFIED" as const : "VERIFYING" as const;
  const transition = await requestPhaseTransition(
    root,
    {
      command: "hf-verify",
      targetPhase,
      operations: ["read", "edit-hyperflow"],
      artifactsChanged: [
        { path: ".hyperflow/quality-report.json", action: "created" },
        { path: ".hyperflow/quality-gates.json", action: "created" },
        ...(verification.workspaceGates === null
          ? []
          : [{ path: ".hyperflow/verification/workspace-gates.json", action: "created" as const }])
      ]
    },
    (state) => ({ state: { ...state, gates: Object.fromEntries(verification.report.gates.map((gate) => [gate.id, gate.status])) } })
  );

  return {
    ok: transition.ok,
    command: "hf-verify" as const,
    verification,
    review,
    handoff,
    blockers: transition.blockers,
    kernel: { phaseAfter: transition.phaseAfter, state: transition.state }
  };
}
