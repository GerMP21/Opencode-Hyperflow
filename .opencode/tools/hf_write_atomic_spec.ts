// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_write_atomic_spec } from "opencode-hyperflow/dist/tools/prd.js";

export default tool({
  description: "Write an atomic specification file with proper frontmatter. Creates a SPEC-XXXX.md file in .hyperflow/specs/ with metadata, acceptance criteria, and traceability.",
  args: {
    targetDir: tool.schema.string().describe("Target directory for HyperFlow artifacts"),
    title: tool.schema.string().describe("Specification title"),
    type: tool.schema.enum(["feature", "bugfix", "refactor", "constraint", "non_goal", "quality"]).optional().describe("Specification type"),
    source: tool.schema.string().optional().describe("Source reference (e.g., prd.md#section-id)"),
    acceptanceCriteria: tool.schema.array(tool.schema.string()).optional().describe("List of acceptance criteria"),
    edgeCases: tool.schema.array(tool.schema.string()).optional().describe("Edge cases to consider"),
    relatedQuestions: tool.schema.array(tool.schema.string()).optional().describe("IDs of related questions"),
    relatedDecisions: tool.schema.array(tool.schema.string()).optional().describe("IDs of related decisions"),
    body: tool.schema.string().optional().describe("Full specification body content"),
  },
  async execute(args, context) {
    const result = await hf_write_atomic_spec({
      targetDir: args.targetDir,
      title: args.title,
      type: args.type,
      source: args.source,
      acceptanceCriteria: args.acceptanceCriteria,
      edgeCases: args.edgeCases,
      relatedQuestions: args.relatedQuestions,
      relatedDecisions: args.relatedDecisions,
      body: args.body,
    });
    
    return {
      success: true,
      id: result.id,
      path: result.path,
      title: result.title,
    };
  },
});
