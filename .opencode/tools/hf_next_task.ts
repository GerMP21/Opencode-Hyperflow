// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_next_task } from "opencode-hyperflow/dist/tools/tasks.js";

export default tool({
  description: "Select the next ready task to implement. Returns the highest-priority unblocked task with its context and acceptance criteria.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing HyperFlow artifacts"),
  },
  async execute(args, context) {
    const result = await hf_next_task({
      targetDir: args.targetDir,
    });
    
    if (!result.task) {
      return {
        success: false,
        message: "No ready tasks found. All tasks may be complete or blocked.",
      };
    }
    
    return {
      success: true,
      taskId: result.task.id,
      title: result.task.title,
      priority: result.task.priority,
      specIds: result.task.specIds,
      notes: result.notes,
    };
  },
});
