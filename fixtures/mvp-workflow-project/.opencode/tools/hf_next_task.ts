<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 * 
 * Purpose: Get next unblocked task from task graph.
 */

export interface NextTaskResult {
  task: Task | null;
  reason: string;
}

import type { Task } from './hf_write_tasks.js';

export async function nextTask(_projectPath: string): Promise<NextTaskResult> {
  throw new Error("Not implemented: nextTask");
}
