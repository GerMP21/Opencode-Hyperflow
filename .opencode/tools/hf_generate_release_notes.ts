// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_generate_release_notes } from "opencode-hyperflow/dist/tools/ci.js";

export default tool({
  description: "Generate release notes from completed tasks, PRs, and changes. Creates structured release documentation with changelog.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
    version: tool.schema.string().describe("Version number for this release"),
    since: tool.schema.string().optional().describe("Git ref or date to include changes since (default: last tag)"),
  },
  async execute(args, context) {
    const result = await hf_generate_release_notes({
      targetDir: args.targetDir,
      version: args.version,
      since: args.since,
    });
    
    return {
      success: true,
      version: result.version,
      releasePath: result.releasePath,
      content: result.content,
    };
  },
});
