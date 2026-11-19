// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_run_fuzz } from "opencode-hyperflow/dist/tools/fuzz.js";

export default tool({
  description: "Run fuzz testing including property-based tests and smoke tests. Generates fuzz report with any failures.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
    mode: tool.schema.enum(["smoke", "property", "targeted"]).optional().describe("Fuzz mode: smoke (quick), property (property-based), or targeted (specific functions)"),
    duration: tool.schema.number().optional().describe("Duration in seconds to run fuzz tests (default: 60)"),
  },
  async execute(args, context) {
    const result = await hf_run_fuzz({
      targetDir: args.targetDir,
      mode: args.mode,
      duration: args.duration,
    });
    
    return {
      success: result.passed,
      passed: result.passed,
      runs: result.runs,
      failures: result.failures,
      duration: result.duration,
      summary: result.summary,
    };
  },
});
