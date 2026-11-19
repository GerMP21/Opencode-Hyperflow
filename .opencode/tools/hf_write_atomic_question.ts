// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_write_atomic_question } from "opencode-hyperflow/dist/tools/prd.js";

export default tool({
  description: "Write an atomic question file with proper frontmatter. Creates a Q-XXXX.md file in .hyperflow/questions/ to track ambiguities that need resolution.",
  args: {
    targetDir: tool.schema.string().describe("Target directory for HyperFlow artifacts"),
    title: tool.schema.string().describe("Question title"),
    reason: tool.schema.string().optional().describe("Why this question matters"),
    blocks: tool.schema.array(tool.schema.string()).optional().describe("IDs of artifacts this question blocks"),
    body: tool.schema.string().optional().describe("Full question description"),
  },
  async execute(args, context) {
    const result = await hf_write_atomic_question({
      targetDir: args.targetDir,
      title: args.title,
      reason: args.reason,
      blocks: args.blocks,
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
