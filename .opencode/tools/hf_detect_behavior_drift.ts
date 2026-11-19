// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_detect_behavior_drift } from "opencode-hyperflow/dist/tools/drift.js";

export default tool({
  description: "Detect behavior drift by comparing current test results with baseline. Identifies tests that changed behavior unexpectedly.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
    baselinePath: tool.schema.string().optional().describe("Path to baseline test results (uses stored baseline if not provided)"),
  },
  async execute(args, context) {
    const result = await hf_detect_behavior_drift({
      targetDir: args.targetDir,
      baselinePath: args.baselinePath,
    });
    
    return {
      success: true,
      driftDetected: result.drift.length > 0,
      driftItems: result.drift,
      newBehaviors: result.newBehaviors,
      missingBehaviors: result.missingBehaviors,
    };
  },
});
