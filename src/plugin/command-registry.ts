import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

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
import { runLoopCommand, recordHostPendingApprovals, type HostPendingApproval } from "../workflows/commands/loop.js";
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

/**
 * The slice of the host's session API a command needs to drive child sessions.
 *
 * It is narrow on purpose: a command can ask for a session bound to a working
 * directory, send it one prompt, and wait for it to go idle. Nothing else
 * about the host leaks into a command module.
 */
export interface CommandSessionDriver {
  /** Creates a session in `directory`, as `agent`, sends it `prompt`, and returns its id. */
  open(input: { directory: string; title: string; prompt: string; agent: string }): Promise<string>;
  /** Resolves when the session has finished its turn and gone idle. */
  wait(sessionID: string): Promise<void>;
  /**
   * The host's own permission prompts left open for a session, when the host
   * exposes them. A worker that stopped at one is reported as waiting for the
   * user rather than as a silent failure.
   */
  pendingApprovals?(sessionID: string): Promise<readonly HostPendingApproval[]>;
}

export interface CommandContext {
  /** The project root every command operates on. */
  readonly root: string;
  /** The raw text the user typed after the command name. */
  readonly prompt: string;
  readonly sessionID?: string;
  /** The host's session API, when the plugin is running inside a host. */
  readonly sessions?: CommandSessionDriver;
}

export interface CommandEntry {
  readonly name: string;
  readonly description: string;
  readonly module: CommandModuleKey;
  /** The agent that owns the command, resolved from its packaged body. */
  readonly agent: string | null;
  /** The workflow phases in which the command is meant to run. */
  readonly requiresPhase: readonly WorkflowPhase[];
  /** The phase the preflight requests, or null when the command does not advance. */
  readonly targetPhase: WorkflowPhase | null;
  readonly operations: readonly WorkflowOperation[];
  /**
   * The packaged prompt body the host sends after a successful preflight.
   * It is loaded from `src/assets/opencode/commands/`, not installed into the
   * project: the plugin is the content source.
   */
  readonly promptBody?: string;
  readonly run: (context: CommandContext) => Promise<unknown>;
}

/** One packaged command prompt body, resolved relative to this module. */
export interface CommandPromptBody {
  /** The command name, taken from the file name (`hf-init.md` → `hf-init`). */
  readonly name: string;
  readonly description: string | null;
  /** The agent the prompt body is meant to run as. */
  readonly agent: string | null;
  /** Absolute path of the packaged file. */
  readonly path: string;
  /** The full file, frontmatter included. */
  readonly content: string;
  /** The prompt body, with the frontmatter removed. */
  readonly body: string;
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

/** Reads `--parallel N` from the command text, or null when it is absent. */
export function parseParallel(prompt: string): number | null {
  const match = /--parallel(?:[=\s]+)(\d+)/.exec(prompt);
  if (match === null) return null;
  const value = Number.parseInt(match[1] ?? "", 10);
  return Number.isFinite(value) ? value : null;
}

/** Mode flags a stale or mistaken invocation might still carry. */
const UNKNOWN_MODE_FLAGS = ["auto", "concurrent", "mixed", "serial-parallel"] as const;

export interface LoopInvocation {
  readonly serial: boolean;
  /** The parsed cap, or null when the invocation has no cap or the cap was invalid. */
  readonly serialCap: number | null;
  /** Why a stated cap was rejected, or null when the cap is valid or absent. */
  readonly serialCapError: string | null;
  readonly parallel: number | null;
  /** A mode flag the command does not implement, such as `--auto`. */
  readonly unknownMode: string | null;
}

/**
 * Parses the loop's mode flags. `--serial`, `--serial N` and `--serial=N` are
 * the serial forms; `--parallel N` is unchanged. A mode flag that no longer
 * exists is reported rather than ignored, so a stale `--auto` does not look
 * like a successful autonomous run.
 */
export function parseLoopInvocation(prompt: string): LoopInvocation {
  const serialMatch = /--serial\b(?:([=\s])(?!--)(\S+))?/.exec(prompt);
  const serial = serialMatch !== null;
  let serialCap: number | null = null;
  let serialCapError: string | null = null;
  const separator = serialMatch?.[1];
  const rawCap = serialMatch?.[2];
  // An explicit `--serial=…` must be a number. A bare `--serial` followed by
  // prose is still just the flag; only a token that looks like a number is
  // read as the cap, so `--serial and --parallel` is not mistaken for a cap.
  if (rawCap !== undefined && (separator === "=" || /^-?\d/.test(rawCap))) {
    if (!/^\d+$/.test(rawCap) || Number.parseInt(rawCap, 10) < 1) {
      serialCapError = `--serial expects a positive integer task cap; received "${rawCap}".`;
    } else {
      serialCap = Number.parseInt(rawCap, 10);
    }
  }

  const unknown = UNKNOWN_MODE_FLAGS.map((flag) => new RegExp(`--${flag}\\b`).exec(prompt)).find((match) => match !== null);

  return {
    serial,
    serialCap,
    serialCapError,
    parallel: parseParallel(prompt),
    unknownMode: unknown === undefined ? null : `--${unknown[0].slice(2)}`
  };
}

/** The instruction a child session receives for one scheduled task. */
export function implementationPrompt(task: { id: string; title: string; description: string }): string {
  return [
    `Implement ${task.id}: ${task.title}.`,
    "",
    task.description,
    "",
    "Use the HyperFlow tools: call hf_begin_task first, write the failing test, implement the change, and record each attempt with hf_record_attempt.",
    "Finish only when the targeted test is green: call hf_complete_task for the task. Do not report the task complete without that call.",
    "If the work needs an approval-gated operation (installing a dependency, running a migration, deleting files, changing security-critical code), call hf_request_approval with the matching kind and the exact resources the operation covers (package names, migration names, file paths), then stop without performing the operation.",
    "Do not call hf_resolve_approval: the user resolves the request with `npx opencode-hyperflow approvals approve <id>` (or reject); the worker never grants it.",
    "Do not modify files outside this task."
  ].join("\n");
}

function firstToken(prompt: string): string {
  return prompt.trim().split(/\s+/)[0] ?? "";
}

/** True only for an explicit `--flag` token, never for the same word in prose. */
export function hasExplicitFlag(prompt: string, name: string): boolean {
  return new RegExp(`(^|\\s)--${name}(\\s|$)`, "i").test(prompt);
}

/** A mode is selected by the first positional token, never by a later word. */
export function explicitMode(prompt: string, modes: readonly string[], fallback: string): string {
  const first = firstToken(prompt);
  return modes.includes(first) ? first : fallback;
}

/** Removes a flag token before free text is stored as feedback. */
function stripFlag(prompt: string, name: string): string {
  return prompt.replace(new RegExp(`(^|\\s)--${name}(?=\\s|$)`, "gi"), " ").replace(/\s+/g, " ").trim();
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
  return { name: `hf-${module}`, description, module, agent: null, requiresPhase, targetPhase, operations, run };
}

export function buildCommandRegistry(agents: ReadonlyMap<string, string> = new Map()): readonly CommandEntry[] {
  const implementationAgent = agents.get("hf-implement") ?? "build-engineer";
  const entries: readonly CommandEntry[] = [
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
      async (context) => invoke("plan", { target: context.root, ...(hasExplicitFlag(context.prompt, "approve") ? { approve: true } : {}) })
    ),
    describe(
      "Re-plan from recorded feedback while preserving earlier plan versions.",
      "replan",
      ["PLAN_CONFIRMED", "PLAN_DRAFTED", "PLAN_REJECTED"],
      "PLAN_DRAFTED",
      ["read", "edit-hyperflow"],
      async (context) => invoke("replan", { target: context.root, feedback: stripFlag(context.prompt, "approve"), ...(hasExplicitFlag(context.prompt, "approve") ? { approve: true } : {}) })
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
        const action = explicitMode(context.prompt, ["begin", "attempt", "complete"], "begin");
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
        const invocation = parseLoopInvocation(context.prompt);
        const driver = context.sessions;
        const scheduled = invocation.serial || (invocation.parallel !== null && invocation.parallel !== 1);
        // A scheduled run (serial or parallel) drives each task through a child
        // session bound to the working directory the scheduler hands over.
        // Without the host's session API the command refuses rather than
        // pretending to implement anything.
        const executor = !scheduled || driver === undefined
          ? undefined
          : async (task: { id: string; title: string; description: string }, work: { workingDirectory: string }) => {
              const sessionID = await driver.open({
                directory: work.workingDirectory,
                title: `${task.id}: ${task.title}`,
                prompt: implementationPrompt(task),
                agent: implementationAgent
              });
              await driver.wait(sessionID);
              const pending = driver.pendingApprovals === undefined ? [] : await driver.pendingApprovals(sessionID);
              if (pending.length > 0) await recordHostPendingApprovals(work.workingDirectory, task.id, pending);
            };
        return invoke("loop", {
          target: context.root,
          ...(taskId === null ? {} : { taskId }),
          ...(invocation.serial
            ? {
                serial: true,
                serialCap: invocation.serialCap,
                ...(invocation.serialCapError === null ? {} : { serialCapError: invocation.serialCapError })
              }
            : {}),
          ...(invocation.parallel === null ? {} : { parallel: invocation.parallel }),
          ...(invocation.unknownMode === null ? {} : { unknownMode: invocation.unknownMode }),
          ...(executor === undefined ? {} : { executor })
        });
      }
    ),
    describe(
      "Evaluate every quality gate, write the verification report and move the project to VERIFIED when it passes.",
      "verify",
      ["IMPLEMENTED", "VERIFYING", "VERIFIED"],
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
      async (context) => invoke("ship", { target: context.root, ...(hasExplicitFlag(context.prompt, "confirm") ? { confirmDirty: true } : {}) })
    ),
    describe(
      "Write the compact handoff a later session continues from.",
      "handoff",
      ["IMPLEMENTED", "VERIFIED", "SHIP_READY", "HANDOFF_READY"],
      "HANDOFF_READY",
      ["read", "edit-hyperflow"],
      async (context) => invoke("handoff", { target: context.root, summary: context.prompt.trim() === "" ? "Workflow reached handoff readiness." : context.prompt })
    ),
    describe(
      "Run the regression-first bugfix workflow for a reported defect.",
      "bugfix",
      ["STACK_SELECTED", "TASKS_READY", "TEST_STRATEGY_READY", "IMPLEMENTING", "IMPLEMENTED", "VERIFYING", "VERIFIED", "HANDOFF_READY", "BLOCKED"],
      null,
      ["read", "edit-hyperflow"],
      async (context) => invoke("bugfix", { target: context.root, ...parseChangeWorkflowPrompt(context.prompt, "BUG", "bugSpecId", "description", "regressionTest") })
    ),
    describe(
      "Run the characterization-first refactor workflow for a stated goal.",
      "refactor",
      ["STACK_SELECTED", "TASKS_READY", "TEST_STRATEGY_READY", "IMPLEMENTING", "IMPLEMENTED", "VERIFYING", "VERIFIED", "HANDOFF_READY", "BLOCKED"],
      null,
      ["read", "edit-hyperflow"],
      async (context) => invoke("refactor", { target: context.root, ...parseChangeWorkflowPrompt(context.prompt, "REFACTOR", "refactorSpecId", "goal", "characterizationTests") })
    ),
    describe(
      "Run a bounded fuzz or property smoke over the project's input space.",
      "fuzz",
      ["IMPLEMENTING", "IMPLEMENTED", "VERIFYING", "VERIFIED"],
      null,
      ["read", "shell"],
      async (context) => {
        const mode = explicitMode(context.prompt, ["smoke", "targeted", "deep"], "smoke");
        return invoke("fuzz", { target: context.root, mode, ...(hasExplicitFlag(context.prompt, "approve") ? { approveDeep: true } : {}) });
      }
    ),
    describe(
      "Remove a behaviour, run the tests and confirm they notice, restoring the source afterwards.",
      "ablate",
      ["IMPLEMENTING", "IMPLEMENTED", "VERIFYING", "VERIFIED"],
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
        const mode = explicitMode(context.prompt, ["soft", "task", "full"], "soft");
        return invoke("reset", { target: context.root, mode, ...(hasExplicitFlag(context.prompt, "approve") ? { approve: true } : {}) });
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
  return entries.map((entry) => ({ ...entry, agent: agents.get(entry.name) ?? null }));
}

/** The packaged command prompt directory, resolved relative to this module. */
export function packagedCommandsDirectory(): string {
  return fileURLToPath(new URL("../assets/opencode/commands/", import.meta.url));
}

/** The packaged agent directory, used to validate a command's owning agent. */
export function packagedAgentsDirectory(): string {
  return fileURLToPath(new URL("../assets/opencode/agents/", import.meta.url));
}

/** Splits frontmatter from the prompt body without requiring a YAML parser. */
function splitFrontmatter(content: string): { fields: string; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content);
  if (match === null) return { fields: "", body: content };
  return { fields: match[1] ?? "", body: content.slice(match[0].length) };
}

function frontmatterValue(fields: string, field: string): string | null {
  const match = new RegExp(`^${field}:\\s*(.+)$`, "m").exec(fields);
  return match?.[1]?.trim() ?? null;
}

/**
 * Loads every packaged command prompt body.
 *
 * A command body that cannot be read is a packaging error: every `/hf-*`
 * command the registry exposes must ship its prompt body, so an unreadable
 * file is reported rather than skipped.
 */
export async function loadCommandPromptBodies(directory: string = packagedCommandsDirectory()): Promise<CommandPromptBody[]> {
  const entries = (await readdir(directory)).sort();

  return Promise.all(
    entries
      .filter((entry) => entry.endsWith(".md"))
      .map(async (entry) => {
        const path = join(directory, entry);
        if (!(await stat(path)).isFile()) {
          throw new Error(`Packaged command body is not a file: ${path}`);
        }
        const content = await readFile(path, "utf8");
        const { fields, body } = splitFrontmatter(content);
        return {
          name: entry.replace(/\.md$/, ""),
          description: frontmatterValue(fields, "description"),
          agent: frontmatterValue(fields, "agent"),
          path,
          content,
          body,
        };
      }),
  );
}

/**
 * Builds the command registry and attaches each command's packaged prompt
 * body. A registry entry without a body would silently register a command
 * that sends no instructions, so the mismatch is a hard packaging error.
 */
export async function buildCommandRegistryWithPrompts(directory?: string): Promise<readonly CommandEntry[]> {
  const bodies = await loadCommandPromptBodies(directory);
  const installedAgents = new Set(
    (await readdir(packagedAgentsDirectory()))
      .filter((entry) => entry.endsWith(".md"))
      .map((entry) => entry.replace(/\.md$/, ""))
  );
  const agents = new Map<string, string>();
  for (const body of bodies) {
    if (body.agent === null || body.agent === "") {
      throw new Error(`Packaged command /${body.name} declares no owning agent`);
    }
    if (!installedAgents.has(body.agent)) {
      throw new Error(`Packaged command /${body.name} names agent "${body.agent}", which is not installed`);
    }
    agents.set(body.name, body.agent);
  }

  const byName = new Map(bodies.map((body) => [body.name, body]));
  return buildCommandRegistry(agents).map((entry) => {
    const prompt = byName.get(entry.name);
    if (prompt === undefined) {
      throw new Error(`Missing packaged prompt body for /${entry.name}`);
    }
    return { ...entry, promptBody: prompt.body };
  });
}

/** The single command the registry exposes under a name. */
export function findCommandEntry(registry: readonly CommandEntry[], name: string): CommandEntry | undefined {
  return registry.find((entry) => entry.name === name);
}

/**
 * The read-only kernel preflight. It reads state, checks whether the command is
 * declared for the current phase, and — only for a command that advances the
 * phase — asks the kernel whether the requested transition is legal.
 *
 * Two modes, because a command that does not advance the phase has no target to
 * request:
 *
 *  - advancing: `targetPhase !== null`; the kernel evaluates the transition and
 *    a task id is supplied only when the target is `IMPLEMENTING`.
 *  - inspecting: `targetPhase === null`; the command is legal in its declared
 *    phases and must never inherit `IMPLEMENTING` and its task requirement.
 *
 * Nothing is written in either mode.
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

  if (!entry.requiresPhase.includes(state.phase)) {
    return {
      ok: false,
      phaseBefore: state.phase,
      phaseAfter: state.phase,
      blockers: [{
        code: "PHASE_NOT_ALLOWED",
        message: `/${entry.name} runs in ${entry.requiresPhase.join(", ")}; the project is in ${state.phase}.`
      }]
    };
  }

  if (entry.targetPhase === null) {
    return { ok: true, phaseBefore: state.phase, phaseAfter: state.phase, blockers: [] };
  }

  const taskId = entry.targetPhase === "IMPLEMENTING" ? parseTaskId(prompt) ?? state.currentTaskId ?? "next" : null;
  return checkPhaseTransition(root, {
    command: entry.name,
    targetPhase: entry.targetPhase,
    operations: [...entry.operations],
    ...(taskId === null ? {} : { taskId })
  });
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

/** Renders the refusal or failure a registered command reports to the host. */
export function renderCommandBlockers(outcome: CommandOutcome): string {
  const intro = outcome.ran
    ? `/${outcome.command} ran and reported failure.`
    : `/${outcome.command} refused its preflight; nothing was run.`;
  const lines = [intro, ""];
  for (const blocker of outcome.blockers) {
    lines.push(`- ${blocker.code}: ${blocker.message}`);
  }
  return lines.join("\n");
}

/** Best-effort state snapshot for a caller that wants to prove a refusal wrote nothing. */
export async function readStateSnapshot(root: string): Promise<State | null> {
  return new ArtifactRepository(root).readState();
}
