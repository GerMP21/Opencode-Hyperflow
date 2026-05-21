<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Activate a plan version as the active plan.
 */
export declare function activatePlan(_planId: string, _projectPath: string): Promise<{
    success: boolean;
    previousPlanId?: string;
}>;
