<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Ingest PRD document into workflow.
 *
 * Inputs:
 * - prdPath: string
 * - projectPath: string
 *
 * Outputs:
 * - Ingestion result with extracted artifacts
 *
 * Preconditions:
 * - PRD file exists
 * - Project is initialized
 *
 * Safety Boundaries:
 * - Must NOT modify original PRD
 * - Must preserve original content
 */
export interface IngestPrdResult {
    success: boolean;
    sourceSaved: boolean;
    specsCreated: number;
    questionsCreated: number;
    decisionsCreated: number;
    errors: string[];
}
export declare function ingestPrd(_prdPath: string, _projectPath: string): Promise<IngestPrdResult>;
