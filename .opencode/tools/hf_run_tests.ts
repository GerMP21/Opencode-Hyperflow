// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_run_tests } from "opencode-hyperflow/dist/tools/testing.js";

export default tool({
  description: "Execute tests for the project or a specific task. Captures output, parses failures, and records results in verification log.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
    command: tool.schema.string().optional().describe("Test command to run (auto-detected if not provided)"),
    taskId: tool.schema.string().optional().describe("Optional task ID to associate results with"),
  },
  async execute(args, context) {
    const result = await hf_run_tests({
      targetDir: args.targetDir,
      command: args.command,
      taskId: args.taskId,
    });
    
    return {
      success: result.passed,
      passed: result.passed,
      exitCode: result.exitCode,
      summary: result.summary,
      failures: result.failures,
      duration: result.duration,
    };
  },
});
