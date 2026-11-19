// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_write_atomic_decision } from "opencode-hyperflow/dist/tools/prd.js";

export default tool({
  description: "Write an atomic decision file with proper frontmatter. Creates a DEC-XXXX.md file in .hyperflow/decisions/ to record explicit product/technology decisions.",
  args: {
    targetDir: tool.schema.string().describe("Target directory for HyperFlow artifacts"),
    title: tool.schema.string().describe("Decision title"),
    context: tool.schema.string().optional().describe("Context that led to this decision"),
    decision: tool.schema.string().optional().describe("What was decided"),
    consequences: tool.schema.array(tool.schema.string()).optional().describe("Consequences of this decision"),
    relatedSpecs: tool.schema.array(tool.schema.string()).optional().describe("IDs of related specifications"),
    resolvedQuestions: tool.schema.array(tool.schema.string()).optional().describe("IDs of questions this decision resolves"),
    body: tool.schema.string().optional().describe("Full decision description"),
  },
  async execute(args, context) {
    const result = await hf_write_atomic_decision({
      targetDir: args.targetDir,
      title: args.title,
      context: args.context,
      decision: args.decision,
      consequences: args.consequences,
      relatedSpecs: args.relatedSpecs,
      resolvedQuestions: args.resolvedQuestions,
      body: args.body,
    });
    
    return {
      success: true,
      id: result.id,
      path: result.path,
      title: result.title,
    };
  },
});
