import { ArtifactRepository } from "../../core/artifacts/index.js";
import { hf_activate_plan, hf_write_plan } from "../../tools/planning.js";
import { hf_write_atomic_decision } from "../../tools/prd.js";
import { rootOf } from "./shared.js";

export async function runReplanCommand(options: { target: string; feedback: string; approve?: boolean; json?: boolean }) {
  const root = rootOf(options.target);
  const repository = new ArtifactRepository(root);
  const previousPlanId = (await repository.readState())?.activePlanId ?? null;
  const feedbackDecision = await hf_write_atomic_decision({ targetDir: root, title: "Replan feedback", decision: options.feedback, consequences: ["Create a new plan version from feedback."] });
  const plan = await hf_write_plan({ targetDir: root, feedback: options.feedback, relatedDecisionIds: [feedbackDecision.id] });
  const activation = options.approve === true ? await hf_activate_plan({ targetDir: root, planId: plan.id }) : null;
  return { ok: true, command: "hf-replan" as const, previousPlanId, plan, feedbackDecision, activation };
}
