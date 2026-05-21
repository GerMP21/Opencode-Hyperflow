<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Update task status in task graph.
 */
export interface UpdateTaskInput {
    taskId: string;
    status: 'pending' | 'in_progress' | 'completed' | 'blocked';
    notes?: string;
}
export declare function updateTask(_input: UpdateTaskInput, _projectPath: string): Promise<{
    success: boolean;
}>;
