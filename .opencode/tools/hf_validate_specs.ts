// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_validate_specs } from "opencode-hyperflow/dist/tools/prd.js";

export default tool({
  description: "Validate all specifications in .hyperflow/specs/ for completeness and correctness. Checks for required fields, testability, and proper formatting.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing HyperFlow artifacts"),
  },
  async execute(args, _context) {
    const result = await hf_validate_specs({
      targetDir: args.targetDir,
    });
    
    return {
      success: result.ok,
      valid: result.ok,
      errors: result.errors,
      warnings: result.warnings,
      specCount: result.specCount,
    };
  },
});
