// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_write_bdd, hf_run_bdd } from "opencode-hyperflow/dist/tools/bdd.js";

export const hf_write_bdd_tool = tool({
  description: "Write BDD (Behavior Driven Development) scenario files from specifications. Creates .feature files with Given/When/Then scenarios.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing HyperFlow artifacts"),
    specId: tool.schema.string().describe("Specification ID to generate BDD scenarios for"),
    framework: tool.schema.enum(["cucumber", "behave", "gauge", "custom"]).optional().describe("BDD framework to target (default: auto-detect)"),
  },
  async execute(args, context) {
    const result = await hf_write_bdd({
      targetDir: args.targetDir,
      specId: args.specId,
      framework: args.framework,
    });
    
    return {
      success: true,
      featurePath: result.featurePath,
      scenarios: result.scenarios,
      framework: result.framework,
    };
  },
});

export const hf_run_bdd_tool = tool({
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

export default hf_write_bdd_tool;
