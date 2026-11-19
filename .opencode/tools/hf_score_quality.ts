// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_score_quality } from "opencode-hyperflow/dist/tools/quality.js";

export default tool({
  description: "Compute overall quality score from quality gates, drift detection, and verification results. Returns weighted quality metrics.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
    weights: tool.schema.object({
      testCoverage: tool.schema.number().optional(),
      typeSafety: tool.schema.number().optional(),
      lintQuality: tool.schema.number().optional(),
      specCoverage: tool.schema.number().optional(),
      behaviorStability: tool.schema.number().optional(),
    }).optional().describe("Optional quality metric weights (uses defaults if not provided)"),
  },
  async execute(args, context) {
    const result = await hf_score_quality({
      targetDir: args.targetDir,
      weights: args.weights,
    });
    
    return {
      success: true,
      overallScore: result.overallScore,
      grade: result.grade,
      breakdown: result.breakdown,
      recommendations: result.recommendations,
    };
  },
});
