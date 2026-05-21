<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Write atomic decision file.
 */
export interface AtomicDecision {
    id: string;
    decision: string;
    context: string;
    rationale: string;
    relatedQuestions: string[];
    decidedAt: string;
}
export declare function writeAtomicDecision(_decision: AtomicDecision, _projectPath: string): Promise<{
    path: string;
    id: string;
}>;
