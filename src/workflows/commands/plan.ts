import { ArtifactRepository } from "../../core/artifacts/index.js";
import { checkPhaseTransition, requestPhaseTransition } from "../../core/workflow/command-transition.js";
import { hf_validate_plan, hf_write_plan } from "../../tools/planning.js";
import { rootOf } from "./shared.js";

export async function runPlanCommand(options: { target: string; approve?: boolean; json?: boolean; taskDependencies?: Record<string, string[]> }) {
  const root = rootOf(options.target);
  const draft = { command: "hf-plan", targetPhase: "PLAN_DRAFTED" as const, operations: ["read", "edit-hyperflow"] };

  const preflight = await checkPhaseTransition(root, draft);
  if (!preflight.ok) {
    return { ok: false, command: "hf-plan" as const, plan: null, activation: null, blockers: preflight.blockers, kernel: { phaseAfter: preflight.phaseAfter, state: null } };
  }

  const plan = await hf_write_plan({
    targetDir: root,
    ...(options.taskDependencies === undefined ? {} : { taskDependencies: options.taskDependencies })
  });
  let transition = await requestPhaseTransition(root, draft, (state) => ({ state }));
  if (!transition.ok) {
    return { ok: false, command: "hf-plan" as const, plan, activation: null, blockers: transition.blockers, kernel: { phaseAfter: transition.phaseAfter, state: transition.state } };
  }

  if (options.approve !== true) {
    return { ok: true, command: "hf-plan" as const, plan, activation: null, blockers: [], kernel: { phaseAfter: transition.phaseAfter, state: transition.state } };
  }

  const validation = await hf_validate_plan({ targetDir: root, planId: plan.id });
  if (!validation.ok) {
    return {
      ok: false,
      command: "hf-plan" as const,
      plan,
      activation: null,
      blockers: validation.errors.map((message) => ({ code: "PLAN_INVALID", message })),
      kernel: { phaseAfter: transition.phaseAfter, state: transition.state }
    };
  }

  const repository = new ArtifactRepository(root);
  const stored = await repository.readPlan(plan.id);
  if (stored === null) {
    return { ok: false, command: "hf-plan" as const, plan, activation: null, blockers: [{ code: "PLAN_MISSING", message: `Plan ${plan.id} was not written.` }], kernel: { phaseAfter: transition.phaseAfter, state: transition.state } };
  }

  const now = new Date().toISOString();
  await repository.writePlan({ frontmatter: { ...stored.frontmatter, status: "active", updatedAt: now }, body: stored.body });
  const previousPlanId = transition.state?.activePlanId ?? null;
  transition = await requestPhaseTransition(
    root,
    { command: "hf-plan.approve", targetPhase: "PLAN_CONFIRMED", operations: ["read", "edit-hyperflow"] },
    (state) => ({
      state: {
        ...state,
        activePlanId: plan.id,
        approvals: { ...state.approvals, planApproved: true },
        metrics: { ...state.metrics, planVersions: Math.max(state.metrics.planVersions, stored.frontmatter.version) }
      }
    })
  );

  if (!transition.ok) {
    return { ok: false, command: "hf-plan" as const, plan, activation: null, blockers: transition.blockers, kernel: { phaseAfter: transition.phaseAfter, state: transition.state } };
  }

  const activePlanPath = await repository.regenerateActivePlan();
  return {
    ok: true,
    command: "hf-plan" as const,
    plan,
    activation: { ok: true, planId: plan.id, previousPlanId, activePlanPath, validation },
    blockers: [],
    kernel: { phaseAfter: transition.phaseAfter, state: transition.state }
  };
}
