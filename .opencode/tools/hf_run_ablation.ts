// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_run_ablation } from "opencode-hyperflow/dist/tools/ablation.js";

export default tool({
  description: "Run ablation testing to identify weak tests. Mutates code and checks if tests catch the mutations. Generates ablation sensitivity report.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
    testCommand: tool.schema.string().optional().describe("Test command to run (auto-detected if not provided)"),
    maxMutations: tool.schema.number().optional().describe("Maximum number of mutations to try (default: 10)"),
  },
  async execute(args, context) {
    const result = await hf_run_ablation({
      targetDir: args.targetDir,
      testCommand: args.testCommand,
      maxMutations: args.maxMutations,
    });
    
    return {
      success: result.completed,
      completed: result.completed,
      mutations: result.mutations,
      caught: result.caught,
      missed: result.missed,
      sensitivity: result.sensitivity,
      summary: result.summary,
    };
  },
});
