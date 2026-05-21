// hyperflow-managed version=1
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
export async function ingestPrd(_prdPath, _projectPath) {
    // TODO: Implement PRD ingestion
    // 1. Read PRD file
    // 2. Save to .hyperflow/prd/source.md
    // 3. Create index.json
    // 4. Extract and create atomic artifacts
    // 5. Return result
    throw new Error("Not implemented: ingestPrd");
}
//# sourceMappingURL=hf_ingest_prd.js.map