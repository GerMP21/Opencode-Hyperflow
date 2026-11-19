// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_implement_task } from "opencode-hyperflow/dist/tools/implementation.js";

export default tool({
  description: "Execute implementation for a task following TDD red-green-refactor cycle. Applies minimal changes to make tests pass with repair cap.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
    taskId: tool.schema.string().describe("Task ID to implement (e.g., TASK-0001)"),
    strategy: tool.schema.enum(["tdd", "minimal", "scaffold"]).optional().describe("Implementation strategy (default: tdd)"),
    maxRepairAttempts: tool.schema.number().optional().describe("Maximum repair attempts before blocking (default: 3)"),
  },
  async execute(args, context) {
    const result = await hf_implement_task({
      targetDir: args.targetDir,
      taskId: args.taskId,
      strategy: args.strategy,
      maxRepairAttempts: args.maxRepairAttempts,
    });
    
    return {
      success: result.completed,
      completed: result.completed,
      blocked: result.blocked,
      repairAttempts: result.repairAttempts,
      testResults: result.testResults,
      filesModified: result.filesModified,
      notes: result.notes,
    };
  },
});
