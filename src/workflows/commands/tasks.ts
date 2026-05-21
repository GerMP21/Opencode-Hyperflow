import { ArtifactRepository } from "../../core/artifacts/index.js";
import { hf_write_tasks } from "../../tools/tasks.js";
import { rootOf } from "./shared.js";

export async function runTasksCommand(options: { target: string; json?: boolean }) {
  const root = rootOf(options.target);
  const tasks = await hf_write_tasks({ targetDir: root });
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  const next = state === null ? null : await repository.writeState({ ...state, phase: "TASKS_READY", updatedAt: new Date().toISOString() });
  return { ok: true, command: "hf-tasks" as const, tasks: { version: 1, tasks: tasks.tasks, blocked: [], completed: [] }, result: tasks, kernel: { phaseAfter: "TASKS_READY", state: next } };
}
