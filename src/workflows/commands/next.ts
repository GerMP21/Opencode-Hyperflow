import { hf_next_task } from "../../tools/tasks.js";
import { rootOf } from "./shared.js";

/**
 * `/hf-next` — selects the next ready task by dependency order, priority,
 * risk, and testability. Selection never writes state or artifacts.
 */
export async function runNextCommand(options: { target: string; json?: boolean }) {
  const root = rootOf(options.target);
  const next = await hf_next_task({ targetDir: root });
  return {
    ok: next.ok,
    command: "hf-next" as const,
    task: next.task,
    ready: next.ready,
    blocked: next.blocked,
    reason: next.reason,
    blockers: next.ok ? [] : [{ code: next.task === null && next.ready.length === 0 ? "NO_READY_TASK" : "TASK_SELECTION_FAILED", message: next.reason }]
  };
}
