import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ArtifactRepository } from "../../core/artifacts/index.js";
import { rootOf, readDecisions } from "./shared.js";

export async function runStatusCommand(options: { target: string; json?: boolean }) {
  const root = rootOf(options.target);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  if (state === null) return { ok: false, command: "hf-status" as const, phase: "UNINITIALIZED" as const, nextAction: "Run hf-init." };
  const activePlan = state.activePlanId === null ? null : await repository.readPlan(state.activePlanId);
  const tasks = await repository.readTasks();
  const currentTask = state.currentTaskId === null ? null : tasks?.tasks.find((task) => task.id === state.currentTaskId) ?? null;
  const blockers = [
    ...(currentTask?.status === "blocked" ? [`${currentTask.id} is blocked`] : []),
    ...(currentTask?.blocked_by.map((id) => `${currentTask.id} blocked by ${id}`) ?? [])
  ];
  const recentDecisions = (await readDecisions(root)).map((decision) => decision.frontmatter).sort((a, b) => b.id.localeCompare(a.id)).slice(0, 5);
  const gatesRaw = await readFile(join(root, ".hyperflow", "quality-gates.json"), "utf8").catch(() => null);
  const gates = gatesRaw === null ? [] : (JSON.parse(gatesRaw) as { gates: unknown[] }).gates;
  return { ok: true, command: "hf-status" as const, phase: state.phase, activePlan: activePlan === null ? null : activePlan.frontmatter, currentTask, blockers, recentDecisions, gates, nextAction: nextAction(state.phase, blockers.length) };
}

function nextAction(phase: string, blockerCount: number): string | null {
  if (blockerCount > 0 || phase === "STACK_UNKNOWN" || phase === "SPEC_BLOCKED") return "hf-clarify";
  const map: Record<string, string> = { INITIALIZED: "hf-load-prd", STACK_SELECTED: "hf-load-prd", PRD_ATOMIZED: "hf-plan", SPEC_CONFIRMED: "hf-plan", PLAN_CONFIRMED: "hf-tasks", TASKS_READY: "hf-testmap", TEST_STRATEGY_READY: "hf-implement", IMPLEMENTED: "hf-verify", VERIFIED: "hf-review", SHIP_READY: "hf-ship" };
  return map[phase] ?? null;
}
