// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_run_bdd } from "opencode-hyperflow/dist/tools/bdd.js";

export default tool({
  description: "Run BDD tests and return results. Executes feature files and reports scenario pass/fail status.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
    featurePath: tool.schema.string().optional().describe("Specific feature file to run (runs all if not specified)"),
  },
  async execute(args, context) {
    const result = await hf_run_bdd({
      targetDir: args.targetDir,
      featurePath: args.featurePath,
    });
    
    return {
      success: result.passed,
      passed: result.passed,
      scenarios: result.scenarios,
      failures: result.failures,
      summary: result.summary,
    };
  },
});
