// hyperflow-managed version=1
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
export async function writeAtomicQuestion(_question, _projectPath) {
    // TODO: Implement question writing
    // 1. Generate next question ID
    // 2. Format as markdown
    // 3. Write to .hyperflow/questions/
    // 4. Return result
    throw new Error("Not implemented: writeAtomicQuestion");
}
//# sourceMappingURL=hf_write_atomic_question.js.map