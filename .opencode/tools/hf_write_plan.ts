// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_write_plan } from "opencode-hyperflow/dist/tools/planning.js";

export default tool({
  description: "Generate a technical plan from confirmed specifications. Creates a PLAN-XXXX.md file that maps specs to implementation tasks.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing HyperFlow artifacts"),
    title: tool.schema.string().optional().describe("Plan title (optional)"),
    feedback: tool.schema.string().optional().describe("Feedback from previous plan iteration (for replanning)"),
    relatedDecisionIds: tool.schema.array(tool.schema.string()).optional().describe("IDs of decisions that inform this plan"),
  },
  async execute(args, context) {
    const result = await hf_write_plan({
      targetDir: args.targetDir,
      title: args.title,
      feedback: args.feedback,
      relatedDecisionIds: args.relatedDecisionIds,
    });
    
    return {
      success: result.validation.ok,
      planId: result.id,
      path: result.path,
      validation: result.validation,
    };
  },
});
