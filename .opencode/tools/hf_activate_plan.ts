// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_activate_plan } from "opencode-hyperflow/dist/tools/planning.js";

export default tool({
  description: "Activate a plan version as the current working plan. Updates state to PLAN_CONFIRMED and sets the active plan reference.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing HyperFlow artifacts"),
    planId: tool.schema.string().describe("ID of the plan to activate (e.g., PLAN-0001)"),
  },
  async execute(args, context) {
    const result = await hf_activate_plan({
      targetDir: args.targetDir,
      planId: args.planId,
    });
    
    return {
      success: result.ok,
      activated: result.ok,
      planId: result.planId,
      previousPlanId: result.previousPlanId,
      activePlanPath: result.activePlanPath,
      validation: result.validation,
    };
  },
});
