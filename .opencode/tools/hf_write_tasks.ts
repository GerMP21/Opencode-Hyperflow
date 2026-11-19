// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_write_tasks } from "opencode-hyperflow/dist/tools/tasks.js";

export default tool({
  description: "Generate a task dependency graph from the active plan. Creates tasks.json with parallelization hints and dependency chains.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing HyperFlow artifacts"),
    planId: tool.schema.string().optional().describe("Plan ID to generate tasks from (uses active plan if not specified)"),
  },
  async execute(args, context) {
    const result = await hf_write_tasks({
      targetDir: args.targetDir,
      planId: args.planId,
    });
    
    return {
      success: true,
      taskCount: result.tasks.length,
      tasks: result.tasks.map(t => ({ id: t.id, title: t.title, status: t.status })),
      readyCount: result.tasks.filter(t => t.status === "ready").length,
      blockedCount: result.tasks.filter(t => t.status === "blocked").length,
    };
  },
});
