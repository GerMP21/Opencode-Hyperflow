// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_handoff } from "opencode-hyperflow/dist/tools/handoff.js";

export default tool({
  description: "Generate handoff document summarizing project state, completed work, open items, and next steps. Creates handoff.md for team transitions.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing HyperFlow artifacts"),
    includeVerification: tool.schema.boolean().optional().describe("Whether to include verification evidence (default: true)"),
    format: tool.schema.enum(["markdown", "json"]).optional().describe("Output format (default: markdown)"),
  },
  async execute(args, context) {
    const result = await hf_handoff({
      targetDir: args.targetDir,
      includeVerification: args.includeVerification,
      format: args.format,
    });
    
    return {
      success: true,
      handoffPath: result.handoffPath,
      content: result.content,
      summary: result.summary,
    };
  },
});
