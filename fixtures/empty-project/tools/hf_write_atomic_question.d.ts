<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Write atomic question file.
 *
 * Inputs:
 * - question: AtomicQuestion
 * - projectPath: string
 *
 * Outputs:
 * - Write result
 *
 * Preconditions:
 * - Question is clear and blocking
 *
 * Safety Boundaries:
 * - Must NOT write non-blocking questions
 */
export interface AtomicQuestion {
    id: string;
    question: string;
    rationale: string;
    blocking: boolean;
    relatedSpecs: string[];
    suggestedAnswers?: string[];
}
export declare function writeAtomicQuestion(_question: AtomicQuestion, _projectPath: string): Promise<{
    path: string;
    id: string;
}>;
