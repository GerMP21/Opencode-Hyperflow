// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_resolve_question } from "opencode-hyperflow/dist/tools/hf_resolve_question.js";

export default tool({
  description: "Resolve an open question by converting it to an accepted decision. Updates linked specifications and records the resolution.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing HyperFlow artifacts"),
    questionId: tool.schema.string().describe("Question ID to resolve (e.g., Q-0001)"),
    decision: tool.schema.string().describe("The decision that resolves this question"),
    context: tool.schema.string().optional().describe("Additional context for the decision"),
    consequences: tool.schema.array(tool.schema.string()).optional().describe("Consequences of this decision"),
  },
  async execute(args, context) {
    const result = await hf_resolve_question({
      targetDir: args.targetDir,
      questionId: args.questionId,
      decision: args.decision,
      context: args.context,
      consequences: args.consequences,
    });
    
    return {
      success: true,
      questionId: result.questionId,
      decisionId: result.decisionId,
      decisionPath: result.decisionPath,
      linkedSpecs: result.linkedSpecs,
    };
  },
});
