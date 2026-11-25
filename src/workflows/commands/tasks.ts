import { checkPhaseTransition, requestPhaseTransition } from "../../core/workflow/command-transition.js";
import { hf_write_tasks } from "../../tools/tasks.js";
import { rootOf } from "./shared.js";

export async function runTasksCommand(options: { target: string; json?: boolean }) {
  const root = rootOf(options.target);
  const wanted = { command: "hf-tasks", targetPhase: "TASKS_READY" as const, operations: ["read", "edit-hyperflow"] };

  const preflight = await checkPhaseTransition(root, wanted);
  if (!preflight.ok) {
    return { ok: false, command: "hf-tasks" as const, blockers: preflight.blockers, kernel: { phaseAfter: preflight.phaseAfter, state: null } };
  }

  const tasks = await hf_write_tasks({ targetDir: root });
  const transition = await requestPhaseTransition(root, wanted, (state) => ({ state }));
  return {
    ok: transition.ok,
    command: "hf-tasks" as const,
    tasks: { version: 1, tasks: tasks.tasks, blocked: [], completed: [], dependenciesDeclared: true },
    result: tasks,
    blockers: transition.blockers,
    kernel: { phaseAfter: transition.phaseAfter, state: transition.state }
  };
}
