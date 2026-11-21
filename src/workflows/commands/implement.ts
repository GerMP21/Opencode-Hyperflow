import { ArtifactRepository } from "../../core/artifacts/index.js";
import { hf_begin_task, hf_complete_task, hf_record_attempt } from "../../tools/lifecycle.js";
import { rootOf } from "./shared.js";

export type ImplementAction = "begin" | "attempt" | "complete";

export interface ImplementCommandOptions {
  target: string;
  taskId?: string;
  action?: ImplementAction;
  summary?: string | null;
  changedFiles?: string[];
  relatedCommand?: string | null;
  json?: boolean;
}

/**
 * `/hf-implement` — red-first task implementation.
 *
 * `begin` drives the task lifecycle through the kernel: it refuses to start
 * when the targeted test already passes. `attempt` records a repair attempt
 * and `complete` finishes a task whose targeted test is green. The workflow
 * phase is only written by the kernel inside the lifecycle tools.
 */
export async function runImplementCommand(options: ImplementCommandOptions) {
  const root = rootOf(options.target);
  const action = options.action ?? "begin";

  try {
    const taskId = options.taskId === undefined ? {} : { taskId: options.taskId };
    const lifecycle =
      action === "attempt"
        ? await hf_record_attempt({
            targetDir: root,
            ...taskId,
            ...(options.changedFiles === undefined ? {} : { changedFiles: options.changedFiles }),
            ...(options.summary === undefined ? {} : { summary: options.summary })
          })
        : action === "complete"
          ? await hf_complete_task({ targetDir: root, ...taskId, ...(options.relatedCommand === undefined ? {} : { relatedCommand: options.relatedCommand }) })
          : await hf_begin_task({ targetDir: root, ...taskId, ...(options.relatedCommand === undefined ? {} : { relatedCommand: options.relatedCommand }) });

    const state = await new ArtifactRepository(root).readState();
    const blockers = lifecycle.ok
      ? []
      : [{ code: action === "begin" && lifecycle.blocked === false ? "RED_TEST_REQUIRED" : "IMPLEMENTATION_BLOCKED", message: lifecycle.message }];

    return {
      ok: lifecycle.ok,
      command: "hf-implement" as const,
      action,
      task: lifecycle.task,
      ...("red" in lifecycle ? { red: lifecycle.red } : {}),
      ...("test" in lifecycle ? { test: lifecycle.test } : {}),
      ...("remainingAttempts" in lifecycle ? { remainingAttempts: lifecycle.remainingAttempts } : {}),
      ...("evidencePath" in lifecycle ? { evidencePath: lifecycle.evidencePath } : {}),
      message: lifecycle.message,
      blockers,
      kernel: { phaseAfter: state?.phase ?? "EMPTY", state }
    };
  } catch (error) {
    const state = await new ArtifactRepository(root).readState().catch(() => null);
    return {
      ok: false,
      command: "hf-implement" as const,
      action,
      task: null,
      message: error instanceof Error ? error.message : String(error),
      blockers: [{ code: "IMPLEMENT_PRECONDITION_FAILED", message: error instanceof Error ? error.message : String(error) }],
      kernel: { phaseAfter: state?.phase ?? "EMPTY", state }
    };
  }
}
