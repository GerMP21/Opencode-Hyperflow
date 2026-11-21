import { ArtifactRepository } from "../core/artifacts/index.js";
import { type State, type WorkflowPhase } from "../core/schemas/index.js";
import { checkPhaseTransition } from "../core/workflow/command-transition.js";
import type { WorkflowBlocker, WorkflowCheckResult, WorkflowOperation } from "../core/workflow/index.js";
import { runAblateCommand } from "../workflows/commands/ablate.js";
import { runBugfixCommand } from "../workflows/commands/bugfix.js";
import { runClarifyCommand } from "../workflows/commands/clarify.js";
import { runFuzzCommand } from "../workflows/commands/fuzz.js";
import { runHandoffCommand } from "../workflows/commands/handoff.js";
import { runImplementCommand } from "../workflows/commands/implement.js";
import { runInitCommand } from "../workflows/commands/init.js";
import { runLoadPrdCommand } from "../workflows/commands/load-prd.js";
import { runLoopCommand } from "../workflows/commands/loop.js";
import { runNextCommand } from "../workflows/commands/next.js";
import { runPlanCommand } from "../workflows/commands/plan.js";
import { runRefactorCommand } from "../workflows/commands/refactor.js";
import { runReplanCommand } from "../workflows/commands/replan.js";
import { runResetCommand } from "../workflows/commands/reset.js";
import { runReviewCommand } from "../workflows/commands/review.js";
import { runShipCommand } from "../workflows/commands/ship.js";
import { runSpecCommand } from "../workflows/commands/spec.js";
import { runStatusCommand } from "../workflows/commands/status.js";
import { runTasksCommand } from "../workflows/commands/tasks.js";
import { runTestmapCommand } from "../workflows/commands/testmap.js";
import { runVerifyCommand } from "../workflows/commands/verify.js";

/**
 * The programmatic command registry.
 *
 * One table maps every `/hf-*` command to the module that owns it, the
 * description the host shows, the workflow phases it expects to run in, and
 * the phase transition its preflight requests. The table is a plain exported
 * function so it can be tested without an OpenCode host, exactly like
 * `buildToolRegistry()`.
 *
 * Every command runs its read-only kernel preflight first. A refusal returns
 * the blockers and never calls the command module, so a blocked invocation
 * cannot write state or artifacts.
 */

export type CommandModuleKey =
  | "ablate"
  | "bugfix"
  | "clarify"
  | "fuzz"
  | "handoff"
  | "implement"
  | "init"
  | "load-prd"
  | "loop"
  | "next"
  | "plan"
  | "refactor"
  | "replan"
  | "reset"
  | "review"
  | "ship"
  | "spec"
  | "status"
  | "tasks"
  | "testmap"
  | "verify";

export type CommandModule = (options: never) => Promise<unknown>;

/** The real module export behind every registry key. */
export const commandModuleExports: Record<CommandModuleKey, CommandModule> = {
  ablate: runAblateCommand,
  bugfix: runBugfixCommand,
  clarify: runClarifyCommand,
  fuzz: runFuzzCommand,
  handoff: runHandoffCommand,
  implement: runImplementCommand,
  init: runInitCommand,
  "load-prd": runLoadPrdCommand,
  loop: runLoopCommand,
  next: runNextCommand,
  plan: runPlanCommand,
  refactor: runRefactorCommand,
  replan: runReplanCommand,
  reset: runResetCommand,
  review: runReviewCommand,
  ship: runShipCommand,
  spec: runSpecCommand,
  status: runStatusCommand,
  tasks: runTasksCommand,
  testmap: runTestmapCommand,
  verify: runVerifyCommand
};

export interface CommandContext {
  /** The project root every command operates on. */
  readonly root: string;
  /** The raw text the user typed after the command name. */
  readonly prompt: string;
  readonly sessionID?: string;
}

export interface CommandEntry {
  readonly name: string;
  readonly description: string;
  readonly module: CommandModuleKey;
  /** The workflow phases in which the command is meant to run. */
  readonly requiresPhase: readonly WorkflowPhase[];
  /** The phase the preflight requests, or null when the command does not advance. */
  readonly targetPhase: WorkflowPhase | null;
  readonly operations: readonly WorkflowOperation[];
  readonly run: (context: CommandContext) => Promise<unknown>;
}

export interface CommandOutcome {
  readonly ok: boolean;
  readonly command: string;
  readonly blockers: readonly WorkflowBlocker[];
  readonly ran: boolean;
  readonly result: unknown;
}

function invoke(key: CommandModuleKey, options: Record<string, unknown>): Promise<unknown> {
  return commandModuleExports[key](options as never);
}

function parseTaskId(prompt: string): string | null {
  const match = /\bTASK-\d{4}\b/.exec(prompt);
  return match === null ? null : match[0];
}

function firstToken(prompt: string): string {
  return prompt.trim().split(/\s+/)[0] ?? "";
}

function hasWord(prompt: string, word: string): boolean {
  return new RegExp(`\\b${word}\\b`, "i").test(prompt);
}

/**
 * `/hf-bugfix <description>` and `/hf-refactor <goal>` start a workflow;
 * `/hf-bugfix SPEC-BUG-0001 <test>` and `/hf-refactor SPEC-REFACTOR-0001 <tests...>`
 * resume it with the test paths whose run decides the precondition.
 */
function parseChangeWorkflowPrompt(prompt: string, kind: "BUG" | "REFACTOR", idKey: string, textKey: string, testsKey: string): Record<string, unknown> {
  const tokens = prompt.trim().split(/\s+/).filter((token) => token !== "");
  const head = tokens[0] ?? "";
  if (!new RegExp(`^SPEC-${kind}-\\d{4}$`).test(head)) return { [textKey]: prompt };
  const tests = tokens.slice(1);
  if (tests.length === 0) return { [idKey]: head };
  return { [idKey]: head, [testsKey]: kind === "BUG" ? tests[0] : tests };
}

function describe(description: string, module: CommandModuleKey, requiresPhase: readonly WorkflowPhase[], targetPhase: WorkflowPhase | null, operations: readonly WorkflowOperation[], run: (context: CommandContext) => Promise<unknown>): CommandEntry {
  return { name: `hf-${module}`, description, module, requiresPhase, targetPhase, operations, run };
}

export function buildCommandRegistry(): readonly CommandEntry[] {
  return [
    describe(
      "Initialize a HyperFlow project: detect the stack, write the artifact tree and record the starting phase.",
      "init",
      ["EMPTY", "INITIALIZED", "STACK_UNKNOWN", "STACK_SELECTED", "PRD_CAPTURED", "PRD_ATOMIZED", "SPEC_DRAFTED", "SPEC_BLOCKED", "SPEC_CONFIRMED", "PLAN_DRAFTED", "PLAN_REJECTED", "PLAN_CONFIRMED", "TASKS_READY", "TEST_STRATEGY_READY", "IMPLEMENTING", "IMPLEMENTED", "VERIFYING", "VERIFIED", "SHIP_READY", "HANDOFF_READY", "BLOCKED"],
      "STACK_SELECTED",
      ["read", "edit-hyperflow"],
      async (context) => invoke("init", { target: context.root })
    ),
    describe(
      "Ingest a PRD document, save it under .hyperflow/prd/ and atomize it into specs, questions and decisions.",
      "load-prd",
      ["INITIALIZED", "STACK_SELECTED", "STACK_UNKNOWN", "PRD_CAPTURED"],
      "PRD_CAPTURED",
      ["read", "edit-hyperflow"],
      async (context) => invoke("load-prd", { target: context.root, path: firstToken(context.prompt) })
    ),
    describe(
      "Draft atomic specifications from supplied text or a PRD snippet.",
      "spec",
      ["INITIALIZED", "STACK_SELECTED", "PRD_CAPTURED", "PRD_ATOMIZED", "SPEC_DRAFTED", "SPEC_BLOCKED"],
      "SPEC_DRAFTED",
      ["read", "edit-hyperflow"],
      async (context) => invoke("spec", { target: context.root, text: context.prompt })
    ),
    describe(
      "Resolve open specification questions and record the answers as decisions.",
      "clarify",
      ["STACK_UNKNOWN", "PRD_ATOMIZED", "SPEC_BLOCKED", "SPEC_DRAFTED"],
      "SPEC_CONFIRMED",
      ["read", "edit-hyperflow"],
      async (context) => invoke("clarify", { target: context.root })
    ),
    describe(
      "Draft the technical plan mapped to the confirmed specifications.",
      "plan",
      ["SPEC_CONFIRMED", "PLAN_REJECTED", "PLAN_DRAFTED"],
      "PLAN_DRAFTED",
      ["read", "edit-hyperflow"],
      async (context) => invoke("plan", { target: context.root, ...(hasWord(context.prompt, "approve") ? { approve: true } : {}) })
    ),
    describe(
      "Re-plan from recorded feedback while preserving earlier plan versions.",
      "replan",
      ["PLAN_CONFIRMED", "PLAN_DRAFTED", "PLAN_REJECTED"],
      "PLAN_DRAFTED",
      ["read", "edit-hyperflow"],
      async (context) => invoke("replan", { target: context.root, feedback: context.prompt, ...(hasWord(context.prompt, "approve") ? { approve: true } : {}) })
    ),
    describe(
      "Build the dependency-aware task graph from the active plan.",
      "tasks",
      ["PLAN_CONFIRMED", "TASKS_READY"],
      "TASKS_READY",
      ["read", "edit-hyperflow"],
      async (context) => invoke("tasks", { target: context.root })
    ),
    describe(
      "Choose the test tooling for the detected stack and write the test map.",
      "testmap",
      ["TASKS_READY", "TEST_STRATEGY_READY"],
      "TEST_STRATEGY_READY",
      ["read", "edit-hyperflow"],
      async (context) => invoke("testmap", { target: context.root })
    ),
    describe(
      "Start, repair or complete a task using the red-first implementation lifecycle.",
      "implement",
      ["TEST_STRATEGY_READY", "IMPLEMENTING", "IMPLEMENTED"],
      "IMPLEMENTING",
      ["read", "edit-app-code"],
      async (context) => {
        const taskId = parseTaskId(context.prompt);
        const action = hasWord(context.prompt, "complete") ? "complete" : hasWord(context.prompt, "attempt") ? "attempt" : "begin";
        return invoke("implement", {
          target: context.root,
          action,
          ...(taskId === null ? {} : { taskId })
        });
      }
    ),
    describe(
      "Select the next unblocked task by dependency order, priority, risk and testability.",
      "next",
      ["TASKS_READY", "TEST_STRATEGY_READY", "IMPLEMENTING", "IMPLEMENTED"],
      null,
      ["read"],
      async (context) => invoke("next", { target: context.root })
    ),
    describe(
      "Advance across ready tasks without user input, stopping at a checkpoint, blocker or repair limit.",
      "loop",
      ["TEST_STRATEGY_READY", "IMPLEMENTING", "IMPLEMENTED"],
      "IMPLEMENTING",
      ["read", "edit-app-code"],
      async (context) => {
        const taskId = parseTaskId(context.prompt);
        return invoke("loop", { target: context.root, ...(taskId === null ? {} : { taskId }) });
      }
    ),
    describe(
      "Evaluate every quality gate, write the verification report and move the project to VERIFIED when it passes.",
      "verify",
      ["IMPLEMENTING", "IMPLEMENTED", "VERIFYING"],
      "VERIFIED",
      ["read", "edit-hyperflow"],
      async (context) => invoke("verify", { target: context.root })
    ),
    describe(
      "Run an evidence-derived review of specifications, tests and security.",
      "review",
      ["IMPLEMENTING", "IMPLEMENTED", "VERIFYING", "VERIFIED", "SHIP_READY"],
      null,
      ["read", "edit-hyperflow"],
      async (context) => invoke("review", { target: context.root })
    ),
    describe(
      "Produce the release artifact set and move the project to SHIP_READY without ever deploying.",
      "ship",
      ["VERIFIED", "SHIP_READY"],
      "SHIP_READY",
      ["read", "edit-hyperflow"],
      async (context) => invoke("ship", { target: context.root, ...(hasWord(context.prompt, "confirm") ? { confirmDirty: true } : {}) })
    ),
    describe(
      "Write the compact handoff a later session continues from.",
      "handoff",
      ["VERIFIED", "SHIP_READY", "HANDOFF_READY"],
      "HANDOFF_READY",
      ["read", "edit-hyperflow"],
      async (context) => invoke("handoff", { target: context.root, summary: context.prompt.trim() === "" ? "Workflow reached handoff readiness." : context.prompt })
    ),
    describe(
      "Run the regression-first bugfix workflow for a reported defect.",
      "bugfix",
      ["STACK_SELECTED", "IMPLEMENTING", "IMPLEMENTED", "VERIFYING", "BLOCKED"],
      null,
      ["read", "edit-hyperflow"],
      async (context) => invoke("bugfix", { target: context.root, ...parseChangeWorkflowPrompt(context.prompt, "BUG", "bugSpecId", "description", "regressionTest") })
    ),
    describe(
      "Run the characterization-first refactor workflow for a stated goal.",
      "refactor",
      ["STACK_SELECTED", "IMPLEMENTING", "IMPLEMENTED", "VERIFYING", "BLOCKED"],
      null,
      ["read", "edit-hyperflow"],
      async (context) => invoke("refactor", { target: context.root, ...parseChangeWorkflowPrompt(context.prompt, "REFACTOR", "refactorSpecId", "goal", "characterizationTests") })
    ),
    describe(
      "Run a bounded fuzz or property smoke over the project's input space.",
      "fuzz",
      ["IMPLEMENTING", "IMPLEMENTED", "VERIFYING"],
      null,
      ["read", "shell"],
      async (context) => {
        const mode = hasWord(context.prompt, "deep") ? "deep" : hasWord(context.prompt, "targeted") ? "targeted" : "smoke";
        return invoke("fuzz", { target: context.root, mode, ...(hasWord(context.prompt, "approve") ? { approveDeep: true } : {}) });
      }
    ),
    describe(
      "Remove a behaviour, run the tests and confirm they notice, restoring the source afterwards.",
      "ablate",
      ["IMPLEMENTING", "IMPLEMENTED", "VERIFYING"],
      null,
      ["read", "edit-app-code", "shell"],
      async (context) => {
        const match = /(\S+)\s+in\s+(\S+)\s*:\s*(.*?)\s*=>\s*(.*)$/s.exec(context.prompt);
        if (match === null) {
          throw new Error("hf-ablate expects: <target> in <file>: <find> => <replace>");
        }
        return invoke("ablate", { target: context.root, ablationTarget: match[1], targetFile: match[2], find: match[3], replace: match[4] });
      }
    ),
    describe(
      "Soft, task or full reset. Full reset requires explicit approval and backs up state first.",
      "reset",
      ["EMPTY", "INITIALIZED", "STACK_UNKNOWN", "STACK_SELECTED", "PRD_CAPTURED", "PRD_ATOMIZED", "SPEC_DRAFTED", "SPEC_BLOCKED", "SPEC_CONFIRMED", "PLAN_DRAFTED", "PLAN_REJECTED", "PLAN_CONFIRMED", "TASKS_READY", "TEST_STRATEGY_READY", "IMPLEMENTING", "IMPLEMENTED", "VERIFYING", "VERIFIED", "SHIP_READY", "HANDOFF_READY", "BLOCKED"],
      "INITIALIZED",
      ["read", "edit-hyperflow"],
      async (context) => {
        const mode = hasWord(context.prompt, "full") ? "full" : hasWord(context.prompt, "task") ? "task" : "soft";
        return invoke("reset", { target: context.root, mode, ...(hasWord(context.prompt, "approve") ? { approve: true } : {}) });
      }
    ),
    describe(
      "Report the current phase, active plan, current task, blockers, decisions, gate status and next action.",
      "status",
      ["EMPTY", "INITIALIZED", "STACK_UNKNOWN", "STACK_SELECTED", "PRD_CAPTURED", "PRD_ATOMIZED", "SPEC_DRAFTED", "SPEC_BLOCKED", "SPEC_CONFIRMED", "PLAN_DRAFTED", "PLAN_REJECTED", "PLAN_CONFIRMED", "TASKS_READY", "TEST_STRATEGY_READY", "IMPLEMENTING", "IMPLEMENTED", "VERIFYING", "VERIFIED", "SHIP_READY", "HANDOFF_READY", "BLOCKED"],
      null,
      ["read"],
      async (context) => invoke("status", { target: context.root })
    )
  ];
}

/** The single command the registry exposes under a name. */
export function findCommandEntry(registry: readonly CommandEntry[], name: string): CommandEntry | undefined {
  return registry.find((entry) => entry.name === name);
}

/**
 * The read-only kernel preflight. It reads state, asks the kernel whether the
 * requested transition is legal, and returns the blockers without writing.
 */
export async function preflightCommand(root: string, entry: CommandEntry, prompt = ""): Promise<WorkflowCheckResult> {
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  if (state === null) {
    return {
      ok: false,
      phaseBefore: "EMPTY",
      phaseAfter: "EMPTY",
      blockers: [{ code: "STATE_MISSING", message: "HyperFlow is not initialized: missing .hyperflow/state.json." }]
    };
  }

  const targetPhase = entry.targetPhase ?? state.phase;
  const taskId = needsTask(entry) ? parseTaskId(prompt) ?? state.currentTaskId ?? "next" : null;
  return checkPhaseTransition(root, {
    command: entry.name,
    targetPhase,
    operations: [...entry.operations],
    ...(taskId === null ? {} : { taskId })
  });
}

function needsTask(entry: CommandEntry): boolean {
  return entry.targetPhase === "IMPLEMENTING";
}

/**
 * Runs one registry entry: preflight first, then the module only if the kernel
 * allowed the transition. The returned blockers come from the kernel or from
 * the command's own result, never from a write the preflight refused.
 */
export async function runCommandEntry(entry: CommandEntry, context: CommandContext): Promise<CommandOutcome> {
  const preflight = await preflightCommand(context.root, entry, context.prompt);
  if (!preflight.ok) {
    return { ok: false, command: entry.name, blockers: preflight.blockers, ran: false, result: null };
  }

  const result = await entry.run(context);
  const domain = result as { ok?: unknown; blockers?: unknown } | null;
  const ok = domain === null || typeof domain !== "object" ? true : domain.ok !== false;
  const blockers = domain !== null && typeof domain === "object" && Array.isArray(domain.blockers) ? (domain.blockers as WorkflowBlocker[]) : [];

  return { ok, command: entry.name, blockers, ran: true, result };
}

/** Renders the refusal a registered command reports to the host. */
export function renderCommandBlockers(outcome: CommandOutcome): string {
  const lines = [`/${outcome.command} refused its preflight; nothing was run.`, ""];
  for (const blocker of outcome.blockers) {
    lines.push(`- ${blocker.code}: ${blocker.message}`);
  }
  return lines.join("\n");
}

/** Best-effort state snapshot for a caller that wants to prove a refusal wrote nothing. */
export async function readStateSnapshot(root: string): Promise<State | null> {
  return new ArtifactRepository(root).readState();
}
