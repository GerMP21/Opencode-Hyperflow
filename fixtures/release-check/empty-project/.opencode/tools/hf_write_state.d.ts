<!-- hyperflow-managed version=1 -->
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
import type { HyperFlowState } from './hf_read_state.js';
export interface WriteStateResult {
    success: boolean;
    path: string;
    previousVersion?: string;
}
export declare function writeState(_projectPath: string, _state: HyperFlowState): Promise<WriteStateResult>;
