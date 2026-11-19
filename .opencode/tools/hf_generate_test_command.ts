// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_generate_test_command } from "opencode-hyperflow/dist/tools/testing.js";

export default tool({
  description: "Generate the appropriate test command for a specific task or project. Considers stack, test framework, and task context.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
    taskId: tool.schema.string().optional().describe("Optional task ID to generate task-specific test command"),
  },
  async execute(args, context) {
    const result = await hf_generate_test_command({
      targetDir: args.targetDir,
      taskId: args.taskId,
    });
    
    return {
      success: result.ok,
      command: result.command,
      reason: result.reason,
    };
  },
});
