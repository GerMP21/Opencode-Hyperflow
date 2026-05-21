<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Detect project technology stack automatically.
 *
 * Inputs:
 * - projectPath: string - Path to project root
 *
 * Outputs:
 * - Stack detection result with language, framework, runtime, database
 *
 * Preconditions:
 * - Project exists and is readable
 *
 * Safety Boundaries:
 * - Must NOT make network requests
 * - Must NOT modify project files
 * - Must NOT assume stack without evidence
 */
export interface StackDetectionResult {
    language: string | null;
    framework: string | null;
    runtime: string | null;
    database: string | null;
    packageManager: string | null;
    confidence: number;
    indicators: string[];
}
export interface DetectStackOptions {
    projectPath: string;
    allowPrompt?: boolean;
}
export declare function detectStack(_options: DetectStackOptions): Promise<StackDetectionResult>;
