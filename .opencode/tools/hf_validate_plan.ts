// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_validate_plan } from "opencode-hyperflow/dist/tools/planning.js";

export default tool({
  description: "Validate a plan for coverage, consistency, and feasibility. Checks that all specs are mapped and no orphaned tasks exist.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing HyperFlow artifacts"),
    planId: tool.schema.string().describe("ID of the plan to validate (e.g., PLAN-0001)"),
  },
  async execute(args, context) {
    const result = await hf_validate_plan({
      targetDir: args.targetDir,
      planId: args.planId,
    });
    
    return {
      success: result.ok,
      valid: result.ok,
      coverage: result.coverage,
      errors: result.errors,
      warnings: result.warnings,
      unmappedSpecs: result.unmappedSpecs,
    };
  },
});
