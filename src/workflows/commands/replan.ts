import { ArtifactRepository } from "../../core/artifacts/index.js";
import { checkPhaseTransition, requestPhaseTransition } from "../../core/workflow/command-transition.js";
import { writePlanComparison, type PlanComparison } from "../../tools/comparison.js";
import { hf_validate_plan, hf_write_plan } from "../../tools/planning.js";
import { hf_write_atomic_decision } from "../../tools/prd.js";
import { rootOf } from "./shared.js";

export async function runReplanCommand(options: { target: string; feedback: string; approve?: boolean; json?: boolean; taskDependencies?: Record<string, string[]> }) {
  const root = rootOf(options.target);
  const repository = new ArtifactRepository(root);
  const initialState = await repository.readState();
  const previousPlanId = initialState?.activePlanId ?? null;
  const previousApproval = initialState?.approvals.planApproved ?? false;
  const previousPlan = previousPlanId === null ? null : await repository.readPlan(previousPlanId);

  const reject = { command: "hf-replan.reject", targetPhase: "PLAN_REJECTED" as const, operations: ["read", "edit-hyperflow"] };
  const rejectPreflight = await checkPhaseTransition(root, reject);
  if (!rejectPreflight.ok) {
    return { ok: false, command: "hf-replan" as const, previousPlanId, plan: null, feedbackDecision: null, comparison: null, activation: null, blockers: rejectPreflight.blockers, kernel: { phaseAfter: rejectPreflight.phaseAfter, state: null } };
  }

  // The recorded approval belongs to the plan being replaced. Clearing it here
  // is what makes the new version require its own confirmation: an activation
  // call cannot inherit the predecessor's grant.
  const rejected = await requestPhaseTransition(root, reject, (state) => ({
    state: { ...state, approvals: { ...state.approvals, planApproved: false } }
  }));
  if (!rejected.ok) {
    return { ok: false, command: "hf-replan" as const, previousPlanId, plan: null, feedbackDecision: null, comparison: null, activation: null, blockers: rejected.blockers, kernel: { phaseAfter: rejected.phaseAfter, state: rejected.state } };
  }

  /**
   * Puts the predecessor approval and phase back when this re-plan cannot
   * finish. The phase moves through the kernel, never by direct state write.
   */
  const restorePredecessorState = async (): Promise<void> => {
    const current = await repository.readState();
    if (current === null) return;
    if (initialState !== null && current.phase !== initialState.phase) {
      await requestPhaseTransition(root, {
        command: "hf-replan.restore",
        targetPhase: initialState.phase,
        operations: ["read", "edit-hyperflow"]
      }).catch(() => null);
    }
    const latest = await repository.readState();
    if (latest === null) return;
    await repository.writeState({
      ...latest,
      approvals: { ...latest.approvals, planApproved: previousApproval }
    });
  };

  /** Restores both the approval and the predecessor's superseded status. */
  const restorePredecessor = async (): Promise<void> => {
    if (previousPlan !== null) {
      await repository.writePlan({ frontmatter: previousPlan.frontmatter, body: previousPlan.body });
    }
    await restorePredecessorState();
  };

  const feedbackDecision = await hf_write_atomic_decision({ targetDir: root, title: "Replan feedback", decision: options.feedback, consequences: ["Create a new plan version from feedback."] });
  const inheritedDependencies = previousPlan?.frontmatter.task_dependencies;
  const plan = await hf_write_plan({
    targetDir: root,
    feedback: options.feedback,
    relatedDecisionIds: [feedbackDecision.id],
    supersedes: previousPlanId,
    ...(options.taskDependencies === undefined
      ? inheritedDependencies === undefined
        ? {}
        : { partialTaskDependencies: inheritedDependencies }
      : { taskDependencies: options.taskDependencies })
  });

  // The comparison is mandatory: when it cannot be produced the operation
  // fails before the predecessor is touched and the new version is left as a
  // non-active draft.
  let comparison: PlanComparison | null = null;
  if (previousPlanId !== null && previousPlan !== null) {
    try {
      const written = await writePlanComparison({ targetDir: root, previousPlanId, planId: plan.id });
      comparison = written.comparison;
    } catch (error) {
      await restorePredecessorState();
      return {
        ok: false,
        command: "hf-replan" as const,
        previousPlanId,
        plan,
        feedbackDecision,
        comparison: null,
        activation: null,
        blockers: [{ code: "COMPARISON_FAILED", message: `Cannot compare ${previousPlanId} with ${plan.id}: ${error instanceof Error ? error.message : String(error)}` }],
        kernel: { phaseAfter: rejected.phaseAfter, state: rejected.state }
      };
    }
  }

  const draft = { command: "hf-replan", targetPhase: "PLAN_DRAFTED" as const, operations: ["read", "edit-hyperflow"] };
  let transition = await requestPhaseTransition(root, draft, (state) => ({ state }));
  if (!transition.ok) {
    await restorePredecessorState();
    return { ok: false, command: "hf-replan" as const, previousPlanId, plan, feedbackDecision, comparison, activation: null, blockers: transition.blockers, kernel: { phaseAfter: transition.phaseAfter, state: transition.state } };
  }

  if (options.approve !== true) {
    return { ok: true, command: "hf-replan" as const, previousPlanId, plan, feedbackDecision, comparison, activation: null, blockers: [], kernel: { phaseAfter: transition.phaseAfter, state: transition.state } };
  }

  const validation = await hf_validate_plan({ targetDir: root, planId: plan.id });
  if (!validation.ok) {
    await restorePredecessorState();
    return {
      ok: false,
      command: "hf-replan" as const,
      previousPlanId,
      plan,
      feedbackDecision,
      comparison,
      activation: null,
      blockers: validation.errors.map((message) => ({ code: "PLAN_INVALID", message })),
      kernel: { phaseAfter: transition.phaseAfter, state: transition.state }
    };
  }

  if (previousPlan !== null && previousPlanId !== null) {
    // Supersede only once the successor is valid, so a failed re-plan leaves
    // the predecessor exactly as it was.
    await repository.writePlan({
      frontmatter: { ...previousPlan.frontmatter, status: "superseded", updatedAt: new Date().toISOString() },
      body: previousPlan.body
    });
  }

  const stored = await repository.readPlan(plan.id);
  if (stored === null) {
    await restorePredecessorState();
    return { ok: false, command: "hf-replan" as const, previousPlanId, plan, feedbackDecision, comparison, activation: null, blockers: [{ code: "PLAN_MISSING", message: `Plan ${plan.id} was not written.` }], kernel: { phaseAfter: transition.phaseAfter, state: transition.state } };
  }
  const now = new Date().toISOString();
  await repository.writePlan({ frontmatter: { ...stored.frontmatter, status: "active", updatedAt: now }, body: stored.body });
  transition = await requestPhaseTransition(
    root,
    { command: "hf-replan.approve", targetPhase: "PLAN_CONFIRMED", operations: ["read", "edit-hyperflow"] },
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
    await repository.writePlan({ frontmatter: { ...stored.frontmatter, status: "draft", updatedAt: new Date().toISOString() }, body: stored.body });
    await restorePredecessor();
    return { ok: false, command: "hf-replan" as const, previousPlanId, plan, feedbackDecision, comparison, activation: null, blockers: transition.blockers, kernel: { phaseAfter: transition.phaseAfter, state: transition.state } };
  }

  const activePlanPath = await repository.regenerateActivePlan();
  return {
    ok: true,
    command: "hf-replan" as const,
    previousPlanId,
    plan,
    feedbackDecision,
    comparison,
    activation: { ok: true, planId: plan.id, previousPlanId, activePlanPath, validation },
    blockers: [],
    kernel: { phaseAfter: transition.phaseAfter, state: transition.state }
  };
}
