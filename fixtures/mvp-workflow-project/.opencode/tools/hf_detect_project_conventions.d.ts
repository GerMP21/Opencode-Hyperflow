<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Detect project coding conventions and style.
 *
 * Inputs:
 * - projectPath: string
 *
 * Outputs:
 * - Convention detection result
 *
 * Preconditions:
 * - Source code exists
 *
 * Safety Boundaries:
 * - Must NOT modify files
 * - Must NOT make assumptions with low confidence
 */
export interface ConventionDetectionResult {
    indentation: string | null;
    quoteStyle: 'single' | 'double' | null;
    semicolons: boolean | null;
    namingConventions: Record<string, string>;
    lintingTools: string[];
    configFiles: string[];
}
export declare function detectProjectConventions(_projectPath: string): Promise<ConventionDetectionResult>;
