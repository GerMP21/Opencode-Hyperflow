// hyperflow-managed version=1
import { tool } from "@opencode-ai/plugin";
import { hf_run_lint, hf_run_typecheck, hf_run_coverage } from "opencode-hyperflow/dist/tools/coverage.js";

export const hf_run_lint_tool = tool({
  description: "Run the project's linter and return results. Auto-detects lint command based on stack.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
  },
  async execute(args, context) {
    const result = await hf_run_lint(args.targetDir);
    return {
      success: result.ok,
      passed: result.ok,
      exitCode: result.exitCode,
      output: result.output,
      summary: result.summary,
    };
  },
});

export const hf_run_typecheck_tool = tool({
  description: "Run TypeScript type checking and return results. Auto-detects typecheck command based on stack.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
  },
  async execute(args, context) {
    const result = await hf_run_typecheck(args.targetDir);
    return {
      success: result.ok,
      passed: result.ok,
      exitCode: result.exitCode,
      output: result.output,
      summary: result.summary,
    };
  },
});

export const hf_run_coverage_tool = tool({
  description: "Run test coverage analysis and return results. Auto-detects coverage command based on stack.",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
  },
  async execute(args, context) {
    const result = await hf_run_coverage(args.targetDir);
    return {
      success: result.ok,
      passed: result.ok,
      exitCode: result.exitCode,
      output: result.output,
      summary: result.summary,
    };
  },
});

export default hf_run_lint_tool;
