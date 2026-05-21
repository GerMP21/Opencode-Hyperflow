<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Run fuzz testing.
 */
export interface FuzzResult {
    success: boolean;
    runs: number;
    failures: number;
    duration: number;
    coverage: number;
}
export declare function runFuzz(_mode: 'smoke' | 'targeted' | 'deep', _projectPath: string): Promise<FuzzResult>;
