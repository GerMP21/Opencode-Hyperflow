// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_atomize_prd } from "opencode-hyperflow/dist/tools/prd.js";

export default tool({
  description: "Atomize an ingested PRD into atomic artifacts: specifications, questions, and decisions. Creates individual markdown files for each artifact with proper frontmatter and traceability.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the ingested PRD"),
    sourcePath: tool.schema.string().describe("Absolute path to the original PRD file"),
    sourceRelativePath: tool.schema.string().describe("Relative path from project root to PRD"),
    raw: tool.schema.string().describe("Raw PRD content"),
    sections: tool.schema.array(
      tool.schema.object({
        id: tool.schema.string(),
        title: tool.schema.string(),
        level: tool.schema.number(),
        content: tool.schema.string(),
        source: tool.schema.string(),
      })
    ).describe("Parsed PRD sections from hf_ingest_prd"),
  },
  async execute(args, context) {
    const result = await hf_atomize_prd({
      targetDir: args.targetDir,
      sourcePath: args.sourcePath,
      sourceRelativePath: args.sourceRelativePath,
      raw: args.raw,
      sections: args.sections,
    });
    
    return {
      success: true,
      specsCreated: result.specs.length,
      questionsCreated: result.questions.length,
      decisionsCreated: result.decisions.length,
      specIds: result.specs.map(s => s.id),
      questionIds: result.questions.map(q => q.id),
      decisionIds: result.decisions.map(d => d.id),
      validation: result.validation,
    };
  },
});
