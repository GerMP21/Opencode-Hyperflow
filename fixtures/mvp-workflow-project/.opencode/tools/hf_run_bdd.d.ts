<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Run BDD tests.
 */
export interface BddResult {
    success: boolean;
    scenarios: number;
    passed: number;
    failed: number;
    pending: number;
}
export declare function runBdd(_projectPath: string): Promise<BddResult>;
