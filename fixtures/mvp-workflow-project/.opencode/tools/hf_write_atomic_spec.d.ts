<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Write atomic specification file.
 *
 * Inputs:
 * - spec: AtomicSpec
 * - projectPath: string
 *
 * Outputs:
 * - Write result
 *
 * Preconditions:
 * - Spec is validated
 *
 * Safety Boundaries:
 * - Must NOT overwrite without check
 * - Must maintain sequential IDs
 */
export interface AtomicSpec {
    id: string;
    title: string;
    description: string;
    actors: string[];
    goals: string[];
    requirements: string[];
    nonGoals: string[];
    constraints: string[];
    acceptanceCriteria: string[];
    edgeCases: string[];
    relatedSpecs: string[];
}
export declare function writeAtomicSpec(_spec: AtomicSpec, _projectPath: string): Promise<{
    path: string;
    id: string;
}>;
