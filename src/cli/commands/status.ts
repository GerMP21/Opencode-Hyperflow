import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

import { ArtifactRepository } from "../../core/artifacts/index.js";
import type { TasksFile } from "../../core/schemas/index.js";
import { inspectPluginRegistration } from "../../installer/config-merge.js";
import { hf_collect_metrics, type TelemetrySummary } from "../../tools/telemetry.js";

export interface StatusCliOptions {
  target: string;
  /** Include the local workflow metric summary in the result. */
  metrics?: boolean;
}

export interface StatusCliResult {
  ok: boolean;
  command: "status";
  target: string;
  installed: boolean;
  phase: string | null;
  activePlanId: string | null;
  currentTask: { id: string; title: string; status: string } | null;
  blockingReasons: string[];
  nextAction: string;
  installation: {
    agents: number;
    pluginRegistered: boolean;
    configPath: string | null;
  };
  /** The local workflow metric summary, when it was requested. */
  metrics: TelemetrySummary | null;
  /** Non-zero when the project cannot proceed. */
  exitCode: 0 | 1;
}

/**
 * `status` reports the phase, the active plan and current task, blockers, and
 * installation health. It is read-only and exits non-zero when the project
 * cannot proceed.
 */
export async function runStatusCli(options: StatusCliOptions): Promise<StatusCliResult> {
  const root = resolve(options.target);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState().catch(() => null);
  const inspection = await inspectPluginRegistration(root).catch(() => null);
  const installation = {
    agents: await countAgents(root),
    pluginRegistered: (inspection?.registrations.length ?? 0) > 0,
    configPath: inspection?.configPath ?? null,
  };

  if (state === null) {
    return {
      ok: false,
      command: "status",
      target: root,
      installed: false,
      phase: null,
      activePlanId: null,
      currentTask: null,
      blockingReasons: ["HyperFlow is not installed: .hyperflow/state.json is missing"],
      nextAction: "Run `npx opencode-hyperflow install` to install HyperFlow, then `npx opencode-hyperflow init`.",
      installation,
      metrics: null,
      exitCode: 1,
    };
  }

  const tasks = await repository.readTasks().catch(() => null) as TasksFile | null;
  const currentTask = state.currentTaskId === null
    ? null
    : tasks?.tasks.find((task) => task.id === state.currentTaskId) ?? null;

  const blockingReasons = collectBlockers(state.phase, currentTask?.status === "blocked" ? currentTask.id : null, currentTask?.blocked_by ?? []);
  const nextAction = nextActionFor(state.phase, blockingReasons.length > 0);
  const ok = blockingReasons.length === 0 && state.phase !== "BLOCKED";
  const metrics = options.metrics === true ? (await hf_collect_metrics({ targetDir: root })).summary : null;

  return {
    ok,
    command: "status",
    target: root,
    installed: true,
    phase: state.phase,
    activePlanId: state.activePlanId,
    currentTask: currentTask === null ? null : { id: currentTask.id, title: currentTask.title, status: currentTask.status },
    blockingReasons,
    nextAction,
    installation,
    metrics,
    exitCode: ok ? 0 : 1,
  };
}

function collectBlockers(phase: string, blockedTaskId: string | null, blockedBy: readonly string[]): string[] {
  const blockers: string[] = [];
  if (phase === "BLOCKED") {
    blockers.push("Workflow phase is BLOCKED");
  }
  if (blockedTaskId !== null) {
    blockers.push(`Current task ${blockedTaskId} is blocked`);
  }
  for (const dependency of blockedBy) {
    blockers.push(`Current task is blocked by ${dependency}`);
  }
  return blockers;
}

function nextActionFor(phase: string, blocked: boolean): string {
  if (blocked) {
    return "Clear the blocking reasons, then run `npx opencode-hyperflow status` again.";
  }
  const map: Record<string, string> = {
    INITIALIZED: "Run hf-load-prd or hf-spec.",
    STACK_UNKNOWN: "Answer the recorded stack question, then run hf-clarify.",
    STACK_SELECTED: "Run hf-load-prd or hf-spec.",
    PRD_ATOMIZED: "Run hf-plan.",
    SPEC_BLOCKED: "Run hf-clarify to resolve open questions.",
    SPEC_CONFIRMED: "Run hf-plan.",
    PLAN_CONFIRMED: "Run hf-tasks.",
    TASKS_READY: "Run hf-testmap.",
    TEST_STRATEGY_READY: "Run hf-implement.",
    IMPLEMENTED: "Run hf-verify.",
    VERIFIED: "Run hf-review.",
    REVIEWED: "Run hf-ship.",
    SHIP_READY: "Run hf-ship.",
  };
  return map[phase] ?? "No next action is defined for this phase.";
}

async function countAgents(root: string): Promise<number> {
  const entries = await readdir(join(root, ".opencode", "agents"), { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isFile() && entry.name.endsWith(".md")).length;
}
