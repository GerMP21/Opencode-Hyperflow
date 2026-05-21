<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 * 
 * Purpose: Read HyperFlow state file.
 * 
 * Inputs:
 * - projectPath: string
 * 
 * Outputs:
 * - State object
 * 
 * Preconditions:
 * - State file exists or can be initialized
 * 
 * Safety Boundaries:
 * - Must NOT modify state
 * - Must NOT cache results
 */

export interface HyperFlowState {
  version: string;
  initializedAt: string;
  currentPhase: string;
  activePlanId: string | null;
  currentTaskId: string | null;
  completedTasks: string[];
  blockedTasks: string[];
  unresolvedQuestions: string[];
  recentDecisions: string[];
  qualityGateStatus: Record<string, string>;
  stack: Record<string, string> | null;
}

export async function readState(_projectPath: string): Promise<HyperFlowState> {
  // TODO: Implement state reading
  // 1. Read .hyperflow/state.json
  // 2. Validate and parse
  // 3. Return state object
  
  throw new Error("Not implemented: readState");
}
