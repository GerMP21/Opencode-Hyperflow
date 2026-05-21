// hyperflow-managed version=1
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Write HyperFlow state file atomically.
 *
 * Inputs:
 * - projectPath: string
 * - state: HyperFlowState
 *
 * Outputs:
 * - Success confirmation
 *
 * Preconditions:
 * - Valid state object
 * - Write permissions available
 *
 * Safety Boundaries:
 * - Must write atomically
 * - Must validate before writing
 * - Must NOT lose data on failure
 */
export async function writeState(_projectPath, _state) {
    // TODO: Implement state writing
    // 1. Validate state schema
    // 2. Write to temp file
    // 3. Atomic rename
    // 4. Return result
    throw new Error("Not implemented: writeState");
}
//# sourceMappingURL=hf_write_state.js.map