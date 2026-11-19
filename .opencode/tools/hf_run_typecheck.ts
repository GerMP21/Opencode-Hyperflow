// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_run_typecheck } from "opencode-hyperflow/dist/tools/coverage.js";

export default tool({
  description: "Run TypeScript type checking and return results. Auto-detects typecheck command based on stack.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
  },
  async execute(args, context) {
    const result = await hf_run_typecheck(args.targetDir);
    return {
      success: result.ok,
      passed: result.ok,
      exitCode: result.exitCode,
      output: result.output,
      summary: result.summary,
    };
  },
});
