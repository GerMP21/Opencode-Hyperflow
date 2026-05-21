<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 * 
 * Purpose: Select tests relevant to current task.
 */

export interface TestSelectionResult {
  unitTests: string[];
  integrationTests: string[];
  bddTests: string[];
  affectedFiles: string[];
}

export async function selectTests(
  _taskId: string,
  _projectPath: string
): Promise<TestSelectionResult> {
  throw new Error("Not implemented: selectTests");
}
