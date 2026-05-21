import { ArtifactRepository } from "../../core/artifacts/index.js";
import { hf_activate_plan, hf_write_plan } from "../../tools/planning.js";
import { rootOf } from "./shared.js";

export async function runPlanCommand(options: { target: string; approve?: boolean; json?: boolean }) {
  const root = rootOf(options.target);
  const plan = await hf_write_plan({ targetDir: root });
  const activation = options.approve === true ? await hf_activate_plan({ targetDir: root, planId: plan.id }) : null;
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  return { ok: true, command: "hf-plan" as const, plan, activation, kernel: { phaseAfter: state?.phase ?? "PLAN_DRAFTED", state } };
}
