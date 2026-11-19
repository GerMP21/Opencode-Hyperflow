// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_compact_context } from "opencode-hyperflow/dist/tools/context.js";

export default tool({
  description: "Build a compact context bundle for session handoff or continuation. Summarizes current state, recent tasks, and key decisions.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing HyperFlow artifacts"),
    includeHistory: tool.schema.boolean().optional().describe("Whether to include full task history (default: false)"),
    maxSize: tool.schema.number().optional().describe("Maximum context size in tokens/characters (default: 4000)"),
  },
  async execute(args, context) {
    const result = await hf_compact_context({
      targetDir: args.targetDir,
      includeHistory: args.includeHistory,
      maxSize: args.maxSize,
    });
    
    return {
      success: true,
      context: result.context,
      size: result.size,
      phase: result.phase,
      activeTasks: result.activeTasks,
      recentDecisions: result.recentDecisions,
    };
  },
});
