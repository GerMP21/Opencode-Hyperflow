import { ArtifactRepository } from "../../core/artifacts/index.js";
import { hf_handoff } from "../../tools/handoff.js";
import { hf_verify_project } from "../../tools/testing.js";
import { runReviewCommand } from "./review.js";
import { rootOf } from "./shared.js";

export async function runVerifyCommand(options: { target: string; json?: boolean }) {
  const root = rootOf(options.target);
  const verification = await hf_verify_project({ targetDir: root });
  const review = await runReviewCommand({ target: root });
  const handoff = await hf_handoff({ targetDir: root, status: verification.ok ? "completed" : "blocked", summary: "Verification completed with recorded quality-gate evidence.", evidencePath: verification.path, nextAction: verification.ok ? "Run hf-review." : "Address setup-required or failed quality gates, then rerun hf-verify." });
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  return { ok: true, command: "hf-verify" as const, verification, review, handoff, kernel: { phaseAfter: state?.phase ?? "VERIFYING", state } };
}
