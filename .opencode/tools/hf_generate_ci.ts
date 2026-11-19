// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_generate_ci } from "opencode-hyperflow/dist/tools/ci.js";

export default tool({
  description: "Generate CI/CD workflow files for the project. Creates GitHub Actions, GitLab CI, or other CI configurations based on stack and workflow requirements.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
    provider: tool.schema.enum(["github", "gitlab", "circleci", "travis"]).describe("CI provider to generate configuration for"),
    workflow: tool.schema.enum(["test", "build", "deploy", "full"]).optional().describe("Workflow type to generate (default: full)"),
  },
  async execute(args, context) {
    const result = await hf_generate_ci({
      targetDir: args.targetDir,
      provider: args.provider,
      workflow: args.workflow,
    });
    
    return {
      success: true,
      provider: result.provider,
      configPath: result.configPath,
      content: result.content,
    };
  },
});
