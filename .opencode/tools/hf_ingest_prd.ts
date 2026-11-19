// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_ingest_prd } from "opencode-hyperflow/dist/tools/prd.js";

export default tool({
  description: "Ingest a PRD markdown file and parse it into structured sections. Reads the file, extracts markdown structure, and creates a PRD index for traceability.",
  args: {
    prdPath: tool.schema.string().describe("Path to the PRD markdown file to ingest"),
    targetDir: tool.schema.string().describe("Target directory for HyperFlow artifacts (default: current directory)"),
    allowExternalPrd: tool.schema.boolean().optional().describe("Whether to allow PRDs outside the project (default: false)"),
  },
  async execute(args, context) {
    const result = await hf_ingest_prd({
      prdPath: args.prdPath,
      targetDir: args.targetDir || context.worktree,
      allowExternalPrd: args.allowExternalPrd,
    });
    
    return {
      success: true,
      sourcePath: result.sourcePath,
      sections: result.sections.length,
      summaryPath: result.summaryPath,
      indexPath: result.indexPath,
    };
  },
});
