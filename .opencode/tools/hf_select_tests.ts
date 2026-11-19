// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_select_tests } from "opencode-hyperflow/dist/tools/testing.js";

export default tool({
  description: "Select the appropriate test framework and libraries for the detected project stack. Returns test configuration including commands and dependencies.",
  args: {
    targetDir: tool.schema.string().describe("Target directory to scan for stack detection"),
  },
  async execute(args, context) {
    const result = await hf_select_tests({
      targetDir: args.targetDir,
    });
    
    return {
      success: result.ok,
      framework: result.framework,
      command: result.command,
      configPath: result.configPath,
      dependencies: result.dependencies,
      coverageCommand: result.coverageCommand,
      typecheckCommand: result.typecheckCommand,
      lintCommand: result.lintCommand,
    };
  },
});
