/**
 * The repair budget shared by the task lifecycle and the loop command.
 *
 * This module once held `hf_implement_task`, a single tool that needed
 * JavaScript callbacks a host tool call can never supply, and that wrote the
 * workflow phase around the kernel. It was replaced by the three lifecycle
 * tools in `lifecycle.ts`; only the budget they share remains here, so the
 * loop and the lifecycle cannot disagree about it.
 */
export const REPAIR_ATTEMPT_LIMIT = 3;
