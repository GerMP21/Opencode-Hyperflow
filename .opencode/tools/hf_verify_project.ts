// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_verify_project } from "opencode-hyperflow/dist/tools/testing.js";

export default tool({
  description: "Run comprehensive project verification including tests, coverage, lint, typecheck, and quality gates. Generates verification report.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
    gates: tool.schema.array(tool.schema.string()).optional().describe("Specific gates to run (runs all if not specified)"),
  },
  async execute(args, context) {
    const result = await hf_verify_project({
      targetDir: args.targetDir,
      gates: args.gates,
    });
    
    return {
      success: result.ok,
      passed: result.ok,
      gateResults: result.gateResults,
      summary: result.summary,
    };
  },
});
