<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Run ablation testing.
 */
export interface AblationResult {
    success: boolean;
    mutations: number;
    detected: number;
    missed: number;
    sensitivity: number;
}
export declare function runAblation(_target: string, _projectPath: string): Promise<AblationResult>;
