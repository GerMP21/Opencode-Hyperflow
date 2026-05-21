<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Generate CI configuration.
 */
export interface CiConfigResult {
    filePath: string;
    content: string;
    platform: string;
}
export declare function generateCi(_platform: string, _projectPath: string): Promise<CiConfigResult>;
