// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { detectStack } from "opencode-hyperflow/dist/adapters/stack-detection.js";

export default tool({
  description: "Detect the project's technology stack and return languages, frameworks, tooling, and whether user stack input is required.",
  args: {
    targetDir: tool.schema.string().describe("Project directory to analyze"),
  },
  async execute(args) {
    const result = await detectStack(args.targetDir);
    const buildTools: string[] = result.buildTools ?? [];
    const output = {
      status: result.status,
      languages: result.languages,
      frameworks: result.frameworks,
      packageManager: result.packageManager,
      testRunners: result.testRunners,
      linters: buildTools.filter((name: string) => /eslint|lint/i.test(name)),
      typecheck: buildTools.find((name: string) => /typescript|typecheck|tsc/i.test(name)) ?? null,
      ci: null,
      requiresUserStackInput: result.status === "unknown",
      evidence: result.evidence,
      questions: result.questions,
    };

    return {
      title: "HyperFlow stack detection",
      output: JSON.stringify(output, null, 2),
      metadata: output,
    };
  },
});
