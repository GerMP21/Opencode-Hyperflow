<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Validate specifications for completeness and consistency.
 */
export interface ValidationResult {
    valid: boolean;
    errors: Array<{
        specId: string;
        message: string;
    }>;
    warnings: Array<{
        specId: string;
        message: string;
    }>;
}
export declare function validateSpecs(_projectPath: string): Promise<ValidationResult>;
