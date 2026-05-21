<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 * 
 * Purpose: Run linting on the codebase.
 */

export interface LintResult {
  success: boolean;
  exitCode: number;
  output: string;
  errors: Array<{ file: string; line: number; message: string }>;
}

export async function runLint(_projectPath: string): Promise<LintResult> {
  throw new Error("Not implemented: runLint");
}
