import { z } from "zod";

import { detectProjectConventions } from "../adapters/project-conventions.js";
import { detectStack, promptForStack } from "../adapters/stack-detection.js";
import { runDoctor } from "../installer/doctor.js";
import * as tools from "../tools/index.js";
import { hf_request_approval } from "../tools/approvals.js";
import { hf_begin_task, hf_complete_task, hf_record_attempt } from "../tools/lifecycle.js";
import { hf_read_state, hf_update_task, hf_write_state } from "../tools/state.js";

/**
 * The authoritative tool registry.
 *
 * Every tool HyperFlow exposes to the host is one entry in this table: its
 * name, its description, the arguments it accepts, and the implementation
 * behind it. There is no second surface — a file added to the source tree
 * does not become a tool.
 *
 * Arguments are declared once, in zod. The host validates them through the
 * standard-schema interface, and the same declaration is what the contract
 * test checks the implementation against.
 */

export interface ToolExecutionContext {
  /** The directory the host is operating in; the default project root. */
  readonly root: string;
  /** Aborted when the user stops the call. */
  readonly signal: AbortSignal;
}

export interface ToolEntry {
  readonly name: string;
  readonly description: string;
  readonly args: z.ZodTypeAny;
  /**
   * What the tool does to the project, declared once. The guard classifies a
   * call from this field instead of keeping a second map that can drift.
   */
  readonly effect?: ToolEffect;
  readonly effectTarget?: ToolEffectTarget;
  // The host validates the call against the schema before it reaches the
  // implementation, so the boundary type is erased here.
  readonly run: (input: unknown, context: ToolExecutionContext) => Promise<unknown>;
}

export type ToolEffect = "read" | "edit-hyperflow" | "edit-app-code" | "shell";
export type ToolEffectTarget = string | ((input: unknown) => string | null);

export interface ToolEffectDeclaration {
  readonly effect: ToolEffect;
  readonly target?: ToolEffectTarget;
}

/**
 * Every tool's effect, keyed by its unsuffixed name. A tool that writes an
 * artifact is `edit-hyperflow`; a tool that executes a project command is
 * `shell`; only a tool that reads is `read`. `buildToolRegistry` refuses to
 * build an entry without a declaration, and the contract test pins the set.
 */
const TOOL_EFFECTS: Readonly<Record<string, ToolEffectDeclaration>> = {
  hf_detect_stack: { effect: "read" },
  hf_prompt_for_stack: { effect: "edit-hyperflow", target: ".hyperflow/questions/Q-0001.md" },
  hf_detect_project_conventions: { effect: "read" },
  hf_read_state: { effect: "read" },
  hf_write_state: { effect: "edit-hyperflow", target: ".hyperflow/state.json" },
  hf_update_task: { effect: "edit-hyperflow", target: ".hyperflow/tasks.json" },
  hf_request_approval: { effect: "edit-hyperflow", target: ".hyperflow/state.json" },
  hf_ingest_prd: { effect: "edit-hyperflow", target: ".hyperflow/prd/source.md" },
  hf_atomize_prd: { effect: "edit-hyperflow", target: ".hyperflow/specs/SPEC-0001.md" },
  hf_write_atomic_spec: { effect: "edit-hyperflow", target: ".hyperflow/specs/SPEC-0001.md" },
  hf_write_atomic_question: { effect: "edit-hyperflow", target: ".hyperflow/questions/Q-0001.md" },
  hf_write_atomic_decision: { effect: "edit-hyperflow", target: ".hyperflow/decisions/DEC-0001.md" },
  hf_resolve_question: { effect: "edit-hyperflow", target: ".hyperflow/decisions/DEC-0001.md" },
  hf_validate_specs: { effect: "read" },
  hf_write_plan: { effect: "edit-hyperflow", target: ".hyperflow/plans/PLAN-0001.md" },
  hf_validate_plan: { effect: "read" },
  hf_activate_plan: { effect: "edit-hyperflow", target: ".hyperflow/state.json" },
  hf_write_tasks: { effect: "edit-hyperflow", target: ".hyperflow/tasks.json" },
  hf_next_task: { effect: "read" },
  hf_select_tests: { effect: "edit-hyperflow", target: ".hyperflow/test-map.json" },
  hf_generate_test_command: { effect: "read" },
  hf_run_tests: { effect: "shell" },
  hf_parse_failures: { effect: "read" },
  hf_run_bdd: { effect: "shell" },
  hf_run_lint: { effect: "shell" },
  hf_run_typecheck: { effect: "shell" },
  hf_run_coverage: { effect: "shell" },
  hf_security_audit: { effect: "read" },
  hf_score_quality: { effect: "edit-hyperflow", target: ".hyperflow/quality-score.json" },
  hf_detect_spec_drift: { effect: "edit-hyperflow", target: ".hyperflow/drift/spec-drift.json" },
  hf_detect_behavior_drift: { effect: "edit-hyperflow", target: ".hyperflow/drift/behavior-drift.json" },
  hf_run_fuzz: { effect: "shell" },
  hf_run_ablation: {
    effect: "edit-app-code",
    target: (input) => {
      const targetFile = (input as { targetFile?: unknown }).targetFile;
      return typeof targetFile === "string" && targetFile !== "" ? targetFile : null;
    }
  },
  hf_generate_ci: { effect: "edit-hyperflow", target: ".hyperflow/ci/github-actions.yml" },
  hf_generate_release_notes: { effect: "edit-hyperflow", target: ".hyperflow/release.md" },
  hf_compact_context: { effect: "read" },
  hf_handoff: { effect: "edit-hyperflow", target: ".hyperflow/handoff.md" },
  hf_doctor: { effect: "shell" },
  hf_verify_project: { effect: "shell" },
  hf_write_bdd: { effect: "edit-hyperflow", target: ".hyperflow/bdd/scenarios.json" },
  hf_begin_task: { effect: "edit-hyperflow", target: ".hyperflow/state.json" },
  hf_record_attempt: { effect: "edit-hyperflow", target: ".hyperflow/state.json" },
  hf_complete_task: { effect: "edit-hyperflow", target: ".hyperflow/state.json" }
};

/** The declared effect for a tool, normalizing the host namespace. */
export function toolEffect(name: string): ToolEffectDeclaration | null {
  const lower = name.toLowerCase();
  const bare = lower.startsWith("hyperflow_") ? lower.slice("hyperflow_".length) : lower;
  return TOOL_EFFECTS[bare] ?? null;
}

/** The names that declare an effect; used by the contract test. */
export function declaredToolEffects(): readonly string[] {
  return Object.keys(TOOL_EFFECTS);
}

const targetDir = z
  .string()
  .optional()
  .describe("Absolute path to the project that owns the .hyperflow/ state. Defaults to the current directory.");

const prdSection = z.object({
  id: z.string(),
  title: z.string(),
  level: z.number(),
  content: z.string(),
  source: z.string(),
});

function entry<T extends z.ZodTypeAny>(
  name: string,
  description: string,
  args: T,
  run: (input: z.infer<T>, context: ToolExecutionContext) => Promise<unknown>,
): ToolEntry {
  return { name, description, args, run: run as unknown as ToolEntry["run"] };
}

/** Drops keys whose value is undefined, so optional arguments stay optional. */
function options<T extends object>(input: T): { [K in keyof T]: Exclude<T[K], undefined> } {
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) output[key] = value;
  }
  return output as { [K in keyof T]: Exclude<T[K], undefined> };
}

/** Every implementation is called with a resolved project root. */
function rooted<T extends { targetDir?: string | null | undefined }>(
  input: T,
  context: ToolExecutionContext,
): T & { targetDir: string } {
  return { ...input, targetDir: input.targetDir ?? context.root };
}

export function buildToolRegistry(): readonly ToolEntry[] {
  const entries: readonly ToolEntry[] = [
    // --- detection -------------------------------------------------------
    entry("hf_detect_stack", "Detect the project's languages, frameworks, package manager and test runners.", z.object({ targetDir }), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return detectStack(root);
    }),
    entry("hf_prompt_for_stack", "Record a stack question when detection cannot decide, so the workflow can proceed.", z.object({ targetDir }), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return promptForStack(root);
    }),
    entry("hf_detect_project_conventions", "Detect the conventions an existing project already follows.", z.object({ targetDir }), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return detectProjectConventions(root);
    }),

    // --- state -----------------------------------------------------------
    entry("hf_read_state", "Read the current workflow state: phase, approvals, gates and metrics.", z.object({ targetDir }), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return hf_read_state({ targetDir: root });
    }),
    entry("hf_write_state", "Write selected state fields. The workflow phase and approvals cannot be written here — phases advance through the kernel and approvals through the human resolution path.", z.object({ targetDir, currentTaskId: z.string().nullish(), activePlanId: z.string().nullish(), stackStatus: z.enum(["unknown", "selected"]).nullish() }).strict(), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return hf_write_state({ targetDir: root, ...options(rest) });
    }),
    entry("hf_update_task", "Change a task's non-terminal status. Completion is not writable here; use hf_complete_task.", z.object({ targetDir, taskId: z.string(), status: z.enum(["pending", "in_progress", "blocked", "failed"]), note: z.string().nullish() }).strict(), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return hf_update_task({ targetDir: root, ...options(rest) });
    }),
    entry("hf_request_approval", "Request an approval for an operation that needs one. The request stays pending until the user resolves it; the model cannot grant it.", z.object({ targetDir, kind: z.string(), resources: z.array(z.string()).optional(), reason: z.string().nullish() }).strict(), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return hf_request_approval({ targetDir: root, ...options(rest) });
    }),

    // --- PRD and specs ----------------------------------------------------
    entry("hf_ingest_prd", "Read a PRD document, save it under .hyperflow/prd/, and index its sections.", z.object({ targetDir, prdPath: z.string(), allowExternalPrd: z.boolean().optional() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_ingest_prd({ targetDir: root, ...options(rest) });
    }),
    entry("hf_atomize_prd", "Turn an ingested PRD into atomic specifications, questions and decisions.", z.object({ targetDir, sourcePath: z.string(), sourceRelativePath: z.string(), raw: z.string(), sections: z.array(prdSection) }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_atomize_prd({ targetDir: root, ...options(rest) });
    }),
    entry("hf_write_atomic_spec", "Write one atomic specification artifact.", z.object({ targetDir, title: z.string(), type: z.enum(["feature", "bugfix", "refactor", "constraint", "non_goal", "quality"]).optional(), source: z.string().nullish(), acceptanceCriteria: z.array(z.string()).optional(), edgeCases: z.array(z.string()).optional(), relatedQuestions: z.array(z.string()).optional(), relatedDecisions: z.array(z.string()).optional(), repo: z.string().optional(), body: z.string().optional() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_write_atomic_spec({ targetDir: root, ...options(rest) });
    }),
    entry("hf_write_atomic_question", "Write one open question artifact.", z.object({ targetDir, title: z.string(), reason: z.string().nullish(), blocks: z.array(z.string()).optional(), body: z.string().optional() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_write_atomic_question({ targetDir: root, ...options(rest) });
    }),
    entry("hf_write_atomic_decision", "Write one decision artifact.", z.object({ targetDir, title: z.string(), context: z.string().nullish(), decision: z.string().nullish(), consequences: z.array(z.string()).optional(), relatedSpecs: z.array(z.string()).optional(), resolvedQuestions: z.array(z.string()).optional(), body: z.string().optional() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_write_atomic_decision({ targetDir: root, ...options(rest) });
    }),
    entry("hf_resolve_question", "Resolve an open question into a recorded decision.", z.object({ targetDir, questionId: z.string(), answer: z.string(), rationale: z.string().nullish() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_resolve_question({ targetDir: root, ...options(rest) });
    }),
    entry("hf_validate_specs", "Validate the specification set for completeness and consistency.", z.object({ targetDir }), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return tools.hf_validate_specs({ targetDir: root });
    }),

    // --- planning ---------------------------------------------------------
    entry("hf_write_plan", "Write a technical plan mapped to the confirmed specifications.", z.object({ targetDir, title: z.string().optional(), feedback: z.string().nullish(), relatedDecisionIds: z.array(z.string()).optional(), taskDependencies: z.record(z.string(), z.array(z.string())).optional() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_write_plan({ targetDir: root, ...options(rest) });
    }),
    entry("hf_validate_plan", "Validate a plan against the confirmed specifications.", z.object({ targetDir, planId: z.string() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_validate_plan({ targetDir: root, ...options(rest) });
    }),
    entry("hf_activate_plan", "Activate a plan version as the current working plan.", z.object({ targetDir, planId: z.string() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_activate_plan({ targetDir: root, ...options(rest) });
    }),

    // --- tasks -----------------------------------------------------------
    entry("hf_write_tasks", "Build the task graph from the active plan.", z.object({ targetDir }), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return tools.hf_write_tasks({ targetDir: root });
    }),
    entry("hf_next_task", "Select the next ready task to work on.", z.object({ targetDir }), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return tools.hf_next_task({ targetDir: root });
    }),

    // --- testing ----------------------------------------------------------
    entry("hf_select_tests", "Choose the test tooling for the detected stack and write the test map.", z.object({ targetDir }), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return tools.hf_select_tests({ targetDir: root });
    }),
    entry("hf_generate_test_command", "Produce the command that runs the tests relevant to a task.", z.object({ targetDir, taskId: z.string().optional() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_generate_test_command({ targetDir: root, ...options(rest) });
    }),
    entry("hf_run_tests", "Run a configured test kind and capture its output and duration. The command comes from the test map; arbitrary commands are refused.", z.object({ targetDir, kind: z.enum(tools.CONFIGURED_TEST_KINDS), taskId: z.string().nullish(), timeoutMs: z.number().optional(), logName: z.string().optional() }).strict(), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_run_configured_tests({ targetDir: root, ...options(rest) });
    }),
    entry("hf_parse_failures", "Compress a failure log into a likely cause and the relevant lines.", z.object({ log: z.string() }), async (input) => {
      return tools.hf_parse_failures(input.log);
    }),
    entry("hf_run_bdd", "Run the behaviour suite and record its evidence.", z.object({ targetDir }).strict(), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return tools.hf_run_bdd({ targetDir: root });
    }),

    // --- quality gates ----------------------------------------------------
    entry("hf_run_lint", "Run the project's lint command and report the gate result.", z.object({ targetDir }).strict(), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return tools.hf_run_lint({ targetDir: root });
    }),
    entry("hf_run_typecheck", "Run the project's typecheck command and report the gate result.", z.object({ targetDir }).strict(), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return tools.hf_run_typecheck({ targetDir: root });
    }),
    entry("hf_run_coverage", "Run the project's coverage command and report the gate result.", z.object({ targetDir }).strict(), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return tools.hf_run_coverage({ targetDir: root });
    }),
    entry("hf_security_audit", "Audit the project for dangerous patterns. Read-only.", z.object({ targetDir, paths: z.array(z.string()).optional() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_security_audit({ targetDir: root, ...options(rest) });
    }),
    entry("hf_score_quality", "Score the project against the quality categories and link each to its evidence.", z.object({ targetDir }), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return tools.hf_score_quality({ targetDir: root });
    }),
    entry("hf_detect_spec_drift", "Detect implementation that no specification accounts for.", z.object({ targetDir }), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return tools.hf_detect_spec_drift({ targetDir: root });
    }),
    entry("hf_detect_behavior_drift", "Detect behaviour changes that were not approved.", z.object({ targetDir, changedFiles: z.array(z.string()).optional() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_detect_behavior_drift({ targetDir: root, ...options(rest) });
    }),

    // --- fuzz and ablation -------------------------------------------------
    entry("hf_run_fuzz", "Run a bounded fuzz or property smoke over the project's input space.", z.object({ targetDir, mode: z.enum(["smoke", "targeted", "deep"]).optional(), seed: z.number().optional(), runs: z.number().optional(), timeoutMs: z.number().optional(), approveDeep: z.boolean().optional() }).strict(), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_run_fuzz({ targetDir: root, ...options(rest) });
    }),
    entry("hf_run_ablation", "Remove a behaviour, run the tests, and check that they notice. The source is restored afterwards.", z.object({ targetDir, target: z.string(), targetFile: z.string(), find: z.string(), replace: z.string(), timeoutMs: z.number().optional() }).strict(), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_run_ablation({ targetDir: root, ...options(rest) });
    }),

    // --- release and context ------------------------------------------------
    entry("hf_generate_ci", "Generate CI configuration from the detected stack and the project's gates.", z.object({ targetDir }), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return tools.hf_generate_ci({ targetDir: root });
    }),
    entry("hf_generate_release_notes", "Generate the release notes, rollback plan and observability checklist.", z.object({ targetDir, version: z.string().optional() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_generate_release_notes({ targetDir: root, ...options(rest) });
    }),
    entry("hf_compact_context", "Build the bounded context pack for a phase or task.", z.object({ targetDir, taskId: z.string().optional(), phase: z.string().optional() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_compact_context({ targetDir: root, ...options(rest) });
    }),
    entry("hf_handoff", "Write the compact handoff a later session continues from.", z.object({ targetDir, taskId: z.string().nullish(), status: z.enum(["completed", "blocked", "in_progress"]), summary: z.string(), evidencePath: z.string().nullish(), failureSummary: z.string().nullish(), changedFiles: z.array(z.string()).optional(), tests: z.array(z.string()).optional(), nextAction: z.string().nullish() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_handoff({ targetDir: root, ...options(rest) });
    }),
    entry("hf_doctor", "Report on the health of the installation and the project's HyperFlow state.", z.object({ targetDir }), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return runDoctor({ target: root });
    }),

    // --- declared additions --------------------------------------------------
    entry("hf_verify_project", "Evaluate every quality gate and write the verification report.", z.object({ targetDir }), async (input, context) => {
      const { targetDir: root } = rooted(input, context);
      return tools.hf_verify_project({ targetDir: root });
    }),
    entry("hf_write_bdd", "Write the behaviour feature file for a task.", z.object({ targetDir, taskId: z.string().optional() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return tools.hf_write_bdd({ targetDir: root, ...options(rest) });
    }),
    entry("hf_begin_task", "Start a task and prove its test is red. Refuses to start when the test already passes.", z.object({ targetDir, taskId: z.string().optional(), relatedCommand: z.string().nullish() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return hf_begin_task({ targetDir: root, ...options(rest) });
    }),
    entry("hf_record_attempt", "Record one repair attempt for a task and its failure.", z.object({ targetDir, taskId: z.string().optional(), changedFiles: z.array(z.string()).optional(), summary: z.string().nullish() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return hf_record_attempt({ targetDir: root, ...options(rest) });
    }),
    entry("hf_complete_task", "Complete a task when its test is green, and write the evidence.", z.object({ targetDir, taskId: z.string().optional(), relatedCommand: z.string().nullish() }), async (input, context) => {
      const { targetDir: root, ...rest } = rooted(input, context);
      return hf_complete_task({ targetDir: root, ...options(rest) });
    }),
  ];
  return entries.map((entry) => {
    const declared = TOOL_EFFECTS[entry.name];
    if (declared === undefined) {
      throw new Error(`Tool ${entry.name} declares no effect`);
    }
    return {
      ...entry,
      effect: declared.effect,
      ...(declared.target === undefined ? {} : { effectTarget: declared.target })
    };
  });
}

export const TOOL_NAMESPACE = "hyperflow";

export const TOOL_NAMESPACE_DESCRIPTION =
  "Structured PRD-to-release workflow automation: specifications, plans, task graphs, test gates, verification and release artifacts.";

/** Finds an entry by name. */
export function findToolEntry(registry: readonly ToolEntry[], name: string): ToolEntry | undefined {
  return registry.find((candidate) => candidate.name === name);
}
