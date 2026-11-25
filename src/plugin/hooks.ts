import { ArtifactRepository } from "../core/artifacts/index.js";
import { evaluatePermission, type PermissionOperation, type PermissionVerdict } from "../core/permissions.js";
import { ApprovalKindSchema, type ApprovalKind, type State } from "../core/schemas/index.js";
import { hf_has_approval } from "../tools/approvals.js";
import type { PluginRuntime } from "./runtime.js";
import { classifyCommand, isDeployCommand } from "./shell-classifier.js";
import { toolEffect } from "./tool-registry.js";

/**
 * Session hooks.
 *
 * Three things the plugin does around a session:
 *
 *  1. It tells the model where the workflow stands — the current phase, the
 *     active blockers, and the next legal actions — so the guidance is backed
 *     by state rather than by prose.
 *  2. It refuses deploy-shaped commands in every phase.
 *  3. It surfaces the phase's permission rules to the model.
 *
 * The boundary is deliberate and documented: the plugin cannot stop the model
 * from using the host's own edit and bash tools on application code. What it
 * does is make every phase transition and every gate artifact kernel-gated, so
 * a bypass leaves the workflow visibly stuck rather than silently green.
 */

const DEPLOY_REFUSAL =
  "HyperFlow does not deploy. The release command produces CI configuration, release notes, a rollback plan and a " +
  "migration checklist; running it is your decision, not the plugin's.";

const APPROVAL_RESOLUTION_REFUSAL =
  "Approvals are resolved by the user, not by the model. Run `npx opencode-hyperflow approvals approve <id>` " +
  "(or `reject`) and leave the decision to the human.";

const APPROVAL_SELF_GRANT_REFUSAL =
  "The model cannot grant an approval. Request one with hf_request_approval; the user resolves it.";

const STATE_MISSING_REFUSAL =
  "HyperFlow is not initialized: missing .hyperflow/state.json. Run /hf-init before a tool that writes or executes.";

const APPROVAL_PAYLOAD_KEYS = ["specsApproved", "planApproved", "dependenciesApproved"] as const;

/** Strips the host namespace so `hyperflow_hf_write_state` and `hf_write_state` classify alike. */
function hyperflowToolName(name: string): string | null {
  const lower = name.toLowerCase();
  if (lower.startsWith("hyperflow_")) return lower.slice("hyperflow_".length);
  if (lower.startsWith("hf_")) return lower;
  return null;
}

function carriesApprovalPayload(input: unknown): boolean {
  if (typeof input !== "object" || input === null) return false;
  const record = input as Record<string, unknown>;
  const nested = typeof record.approvals === "object" && record.approvals !== null ? (record.approvals as Record<string, unknown>) : null;
  return APPROVAL_PAYLOAD_KEYS.some((key) => record[key] !== undefined || nested?.[key] !== undefined);
}

/** The ten approval kinds the workflow recognises, taken from the state schema. */
export const APPROVAL_KINDS = ApprovalKindSchema.options;
export type { ApprovalKind };

export interface WorkflowContextSummary {
  readonly phase: string;
  readonly blockers: readonly string[];
  readonly nextActions: readonly string[];
  readonly rules: readonly string[];
}

/** Reads the workflow state and turns it into the context the model needs. */
export async function summarizeWorkflow(runtime: PluginRuntime, targetDir?: string | null): Promise<WorkflowContextSummary> {
  const repository = runtime.repository(targetDir);
  const state = await repository.readState();

  if (state === null) {
    return {
      phase: "EMPTY",
      blockers: ["HyperFlow is not initialized in this project."],
      nextActions: ["Run /hf-init to detect the stack and create the artifact tree."],
      rules: ["No project may be edited until /hf-init has run."],
    };
  }

  const blockers: string[] = [];
  if (state.project.stackStatus === "unknown") blockers.push("The project stack is unknown.");
  if (!state.approvals.specsApproved && state.artifactCounters.spec > 0) blockers.push("The specifications are not approved.");
  if (!state.approvals.planApproved && state.artifactCounters.plan > 0) blockers.push("The plan is not approved.");
  if (state.phase === "BLOCKED") blockers.push("The workflow is blocked and cannot advance until the blocker is cleared.");

  const nextActions: string[] = [];
  switch (state.phase) {
    case "EMPTY":
    case "INITIALIZED":
      nextActions.push("Run /hf-load-prd <path> or /hf-spec <text> to capture the requirements.");
      break;
    case "STACK_UNKNOWN":
      nextActions.push("Answer the stack question with /hf-clarify.");
      break;
    case "PRD_ATOMIZED":
      nextActions.push("Run /hf-clarify to resolve the open questions.");
      break;
    case "SPEC_CONFIRMED":
      nextActions.push("Run /hf-plan to produce the technical plan.");
      break;
    case "PLAN_CONFIRMED":
      nextActions.push("Run /hf-tasks to build the task graph.");
      break;
    case "TASKS_READY":
      nextActions.push("Run /hf-testmap to choose the test tooling.");
      break;
    case "TEST_STRATEGY_READY":
      nextActions.push("Run /hf-implement to start the first task.");
      break;
    case "IMPLEMENTING":
      nextActions.push("Run /hf-verify when the task is green.");
      break;
    case "VERIFIED":
      nextActions.push("Run /hf-ship to produce the release artifacts.");
      break;
    default:
      nextActions.push("Run /hf-status to see where the workflow stands.");
      break;
  }

  const rules = [
    "Only the workflow kernel may change the phase.",
    "Read is allowed; edits, shell commands, dependency installs, deletions, migrations and commits need approval.",
    "Deployment is never performed by HyperFlow.",
  ];

  return { phase: state.phase, blockers, nextActions, rules };
}

/** Renders the workflow context as the system text the model receives. */
export function renderContextBlock(summary: WorkflowContextSummary): string {
  const lines = [
    "## HyperFlow workflow state",
    "",
    `Current phase: ${summary.phase}`,
    "",
    "Active blockers:",
    ...(summary.blockers.length === 0 ? ["- none"] : summary.blockers.map((blocker) => `- ${blocker}`)),
    "",
    "Next legal actions:",
    ...summary.nextActions.map((action) => `- ${action}`),
    "",
    "Rules for this phase:",
    ...summary.rules.map((rule) => `- ${rule}`),
  ];
  return lines.join("\n");
}

/** True when a command resolves to a deployment operation. */
export function isDeployShaped(command: string): boolean {
  return isDeployCommand(command);
}

/** Extracts a shell command from an arbitrary tool input, when there is one. */
export function shellCommandOf(input: unknown): string | null {
  if (typeof input === "string") return input;
  if (typeof input !== "object" || input === null) return null;
  const record = input as Record<string, unknown>;
  for (const key of ["command", "cmd", "script", "input"]) {
    const value = record[key];
    if (typeof value === "string") return value;
  }
  return null;
}

/** Extracts the file path a tool input targets, when there is one. */
export function pathOf(input: unknown): string | null {
  if (typeof input !== "object" || input === null) return null;
  const record = input as Record<string, unknown>;
  for (const key of ["filePath", "path", "file", "filename", "target"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  return null;
}

/** Resolves a shell command to the operation category its grant would cover. */
export function resolveShellOperation(command: string): PermissionOperation {
  return classifyCommand(command).operation;
}

/** Resolves a host tool call to the operation the permission table evaluates. */
export function resolveToolOperation(tool: string, input: unknown): { operation: PermissionOperation; target: string } | null {
  const name = tool.toLowerCase();
  const command = shellCommandOf(input);
  const path = pathOf(input);
  const target = path ?? command ?? "";

  // HyperFlow's own tools are the plugin's surface, not the model's: each one
  // writes only under `.hyperflow/` (or the release artifacts the release row
  // allows) and enforces its own preconditions through the kernel. The table
  // governs what the model may do to the project directly, so these tools are
  // not application-code edits — except when they carry a command, which is a
  // shell operation and is judged as one.
  if (isHyperflowTool(name)) {
    if (command !== null) return { operation: resolveShellOperation(command), target };
    const declared = toolEffect(name);
    if (declared !== null) {
      const effectTarget = typeof declared.target === "function" ? declared.target(input) : (declared.target ?? "");
      return { operation: declared.effect, target: effectTarget ?? "" };
    }
    return { operation: "read", target };
  }

  if (command !== null && /bash|shell|exec|command|terminal/.test(name)) {
    return { operation: resolveShellOperation(command), target };
  }
  if (/delete|remove|unlink/.test(name)) return { operation: "delete-files", target };
  if (/read|cat|view|list|glob|grep/.test(name)) return { operation: "read", target };
  if (/write|edit|patch|apply|create|multiedit/.test(name)) {
    return { operation: path !== null && path.replace(/\\/g, "/").includes(".hyperflow/") ? "edit-hyperflow" : "edit-app-code", target };
  }
  if (command !== null) return { operation: resolveShellOperation(command), target };
  if (path !== null) {
    return { operation: path.replace(/\\/g, "/").includes(".hyperflow/") ? "edit-hyperflow" : "edit-app-code", target };
  }
  return null;
}

/** True when the call names a tool of the HyperFlow plugin namespace. */
function isHyperflowTool(name: string): boolean {
  return name.startsWith("hyperflow_") || name.startsWith("hf_");
}

/** Renders a structured refusal that names the phase, target and blocking rule. */
export function renderPermissionRefusal(verdict: PermissionVerdict): string {
  const lines = [
    `Refused: ${verdict.operation}`,
    `Phase: ${verdict.phase}`,
    `Target: ${verdict.target === "" ? "(none)" : verdict.target}`,
    `Rule: ${verdict.rule}`,
    `Reason: ${verdict.reason}`
  ];
  if (verdict.approvalKind !== null) {
    lines.push(`Missing: ${verdict.approvalKind} approval covering ${verdict.target === "" ? "the operation" : verdict.target}`);
  }
  return lines.join("\n");
}

/**
 * The session context hook.
 *
 * The host calls this before a model request. We push the workflow state as a
 * system part, bounded to the phase, the blockers and the next actions — never
 * raw artifacts or logs.
 */
export function createContextHook(
  runtime: PluginRuntime,
  options: { browserAutomation?: string | null } = {}
) {
  return async (input: { system: Array<{ type: "text"; text: string }> }): Promise<void> => {
    const summary = await summarizeWorkflow(runtime);
    const block = renderContextBlock(summary);
    const note = options.browserAutomation ?? null;
    input.system.push({
      type: "text",
      text: note === null ? block : `${block}\n\nBrowser automation:\n- ${note}`
    });
  };
}

/**
 * Records a deploy refusal without masking it when the project cannot be read.
 * A refusal is evidence, so it belongs in the audit log when a runtime exists.
 */
async function auditDeployRefusal(runtime: PluginRuntime | undefined, tool: string, target: string | null): Promise<void> {
  if (runtime === undefined) return;
  try {
    const repository = runtime.repository();
    const state = await repository.readState();
    await repository.appendAuditEvent({
      id: `AUD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      runId: null,
      event: "deploy.refused",
      phase: state?.phase ?? "EMPTY",
      occurredAt: new Date().toISOString(),
      actor: "system",
      details: { tool, target, outcome: "denied" }
    });
  } catch {
    // The refusal itself is the contract; an unwritable audit log must not hide it.
  }
}

/**
 * The tool guard.
 *
 * Deploy-shaped commands are refused in every phase, before any other rule.
 * With a runtime the guard also enforces the phase-scoped permission table:
 * an operation outside the phase's paths is refused, and an operation that
 * needs a grant is refused unless `hf_has_approval` covers its target. The
 * refusal is an error, because a silent pass would be a lie.
 */
export function createToolGuard(runtime?: PluginRuntime) {
  return async (input: { tool: string; input: unknown }): Promise<void> => {
    const command = shellCommandOf(input.input);
    if (command !== null && isDeployShaped(command)) {
      await auditDeployRefusal(runtime, input.tool, command);
      throw new Error(DEPLOY_REFUSAL);
    }

    const hyperflowTool = hyperflowToolName(input.tool);
    if (hyperflowTool === "hf_resolve_approval") throw new Error(APPROVAL_RESOLUTION_REFUSAL);
    if (hyperflowTool !== null && carriesApprovalPayload(input.input)) throw new Error(APPROVAL_SELF_GRANT_REFUSAL);

    const resolved = resolveToolOperation(input.tool, input.input);
    if (resolved !== null && resolved.operation === "deploy") {
      await auditDeployRefusal(runtime, input.tool, command ?? resolved.target);
      throw new Error(DEPLOY_REFUSAL);
    }

    // Without a runtime there is no project to read. The deploy denial above
    // still applies; everything else is left to the host.
    if (runtime === undefined) return;

    const state = await runtime.repository().readState();
    if (state === null) {
      // A HyperFlow write or command before initialization would create the
      // state tree as a side effect of the operation the guard is meant to
      // govern. Reads still work, and host tools are left to the host.
      if (hyperflowTool !== null && resolved !== null && resolved.operation !== "read") {
        throw new Error(STATE_MISSING_REFUSAL);
      }
      return;
    }

    // A refactor with unapproved behaviour drift must not be completed. The
    // approval may have been granted after the refactor started, so the grant
    // is checked here rather than trusting the recorded drift status.
    if (isCompletionTool(input.tool)) {
      await refuseUnapprovedRefactorCompletion(runtime, state);
    }

    if (resolved === null) return;

    // While a bugfix or refactor is active, its precondition decides whether
    // application code may be edited. The BUGFIX/REFACTOR permission rows carry
    // the regression-test and characterization-test gates, so the active
    // workflow's context is what the table must see. Projects with no active
    // change keep the ordinary phase-table behaviour below.
    const active = state.activeChange;
    if (active !== undefined && resolved.operation === "edit-app-code") {
      const verdict = evaluatePermission({
        phase: active.mode === "bugfix" ? "BUGFIX" : "REFACTOR",
        operation: resolved.operation,
        target: resolved.target,
        context: active.precondition
      });

      if (!verdict.allowed) {
        if (verdict.approvalKind !== null) {
          const grant = await hf_has_approval({ targetDir: runtime.root, kind: verdict.approvalKind, resource: resolved.target });
          if (grant.allowed) return;
        }
        throw new Error(renderPermissionRefusal(verdict));
      }
      return;
    }

    const verdict = evaluatePermission({ phase: state.phase, operation: resolved.operation, target: resolved.target });
    if (verdict.operation === "deploy") {
      await auditDeployRefusal(runtime, input.tool, command ?? resolved.target);
      throw new Error(DEPLOY_REFUSAL);
    }
    if (verdict.allowed) return;

    if (verdict.approvalKind !== null) {
      const grant = await hf_has_approval({ targetDir: runtime.root, kind: verdict.approvalKind, resource: resolved.target });
      if (grant.allowed) return;
    }

    throw new Error(renderPermissionRefusal(verdict));
  };
}

/** True when the host is invoking the task-completion tool. */
function isCompletionTool(tool: string): boolean {
  return /hf_complete_task$/.test(tool);
}

/**
 * Refuses a refactor completion when behaviour drift is still uncovered by an
 * approved `refactor-behavior-change` grant, naming every uncovered behaviour.
 */
async function refuseUnapprovedRefactorCompletion(runtime: PluginRuntime, state: State): Promise<void> {
  const active = state.activeChange;
  if (active === undefined || active.mode !== "refactor") return;

  const unapproved = active.precondition.unapprovedBehaviors ?? [];
  if (unapproved.length === 0) return;

  const uncovered: string[] = [];
  for (const behavior of unapproved) {
    const grant = await hf_has_approval({ targetDir: runtime.root, kind: "refactor-behavior-change", resource: behavior });
    if (!grant.allowed) uncovered.push(behavior);
  }
  if (uncovered.length === 0) return;

  throw new Error(
    `Refused: the refactor cannot complete because behavior drift is not approved: ${uncovered.join(", ")}. ` +
      `Request and record a refactor-behavior-change approval naming each changed behavior.`
  );
}

/** The artifact repository for a root, used by the hooks. */
export function repositoryFor(runtime: PluginRuntime, targetDir?: string | null): ArtifactRepository {
  return runtime.repository(targetDir);
}
