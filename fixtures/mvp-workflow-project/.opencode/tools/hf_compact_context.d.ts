<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Compact context for continuation.
 */
export interface CompactContextResult {
    summary: string;
    keyDecisions: string[];
    changedFiles: string[];
    nextActions: string[];
    compressed: boolean;
}
export declare function compactContext(_projectPath: string): Promise<CompactContextResult>;
