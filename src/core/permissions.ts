import { ApprovalKindSchema, type ApprovalKind, type WorkflowPhase } from "./schemas/index.js";

/**
 * The phase-scoped permission table.
 *
 * The nine rows come from the PRD's phase-safety table (section 19.2) and
 * `openspec/changes/v1-parity-opencode-2/specs/safety-approvals/spec.md`.
 * Every row declares the paths a phase may write, the operations it permits,
 * and the operation categories that need a recorded grant before they run.
 *
 * The table is pure data: it never reads state and never writes anything. The
 * plugin's `execute.before` hook combines a verdict with `hf_has_approval` to
 * decide whether an operation actually proceeds.
 */

export const permissionPhases = [
  "PRD_INGESTION",
  "SPEC",
  "PLANNING",
  "REPLANNING",
  "IMPLEMENTATION",
  "BUGFIX",
  "REFACTOR",
  "VERIFICATION",
  "RELEASE"
] as const;

export type PermissionPhase = (typeof permissionPhases)[number];

export const permissionOperations = [
  "read",
  "edit-hyperflow",
  "edit-app-code",
  "shell",
  "dependency-install",
  "delete-files",
  "migration",
  "commit",
  "deploy"
] as const;

export type PermissionOperation = (typeof permissionOperations)[number];

export interface PermissionContext {
  /** Bugfix gate: a regression test reproducing the defect has been observed failing. */
  readonly regressionTestObserved?: boolean;
  /** Refactor gate: characterization tests exist or are confirmed sufficient. */
  readonly characterizationSufficient?: boolean;
  /** Refactor gate: the edit changes observable behaviour and needs an explicit grant. */
  readonly changesBehavior?: boolean;
  /** The bug or refactor spec the active change workflow belongs to. */
  readonly workflowSpecId?: string;
  /** Human-readable statement of the precondition that is still unmet. */
  readonly missingPrecondition?: string;
}

export interface PermissionInput {
  /** A concrete workflow phase or one of the nine phase-table rows. */
  readonly phase: WorkflowPhase | PermissionPhase;
  readonly operation: PermissionOperation;
  /** The path, package or command the operation targets. */
  readonly target: string;
  readonly context?: PermissionContext;
}

export interface PermissionVerdict {
  /** True when the operation may proceed without a grant right now. */
  readonly allowed: boolean;
  readonly reason: string;
  /** The grant that unblocks the operation, or null when no grant can. */
  readonly approvalKind: ApprovalKind | null;
  readonly phase: PermissionPhase;
  readonly operation: PermissionOperation;
  readonly target: string;
  /** The path/operation rule that produced the verdict. */
  readonly rule: string;
  /** The workflow precondition that must be satisfied first, or null when none applies. */
  readonly missingPrecondition: string | null;
}

export interface PhaseRule {
  readonly phase: PermissionPhase;
  readonly writablePaths: readonly string[];
  readonly permitted: readonly PermissionOperation[];
  /** Operation categories that require a recorded grant of this kind. */
  readonly approvalRequired: Partial<Record<PermissionOperation, ApprovalKind>>;
  readonly rule: string;
}

const implementationOperations: readonly PermissionOperation[] = [
  "read",
  "edit-hyperflow",
  "edit-app-code",
  "shell",
  "dependency-install",
  "delete-files",
  "migration",
  "commit"
];

const implementationApprovals: Partial<Record<PermissionOperation, ApprovalKind>> = {
  "dependency-install": "dependency",
  "delete-files": "delete-files",
  migration: "migration",
  commit: "commit"
};

/**
 * The nine phase rows. Writable paths are relative to the project root.
 * `read` is always permitted regardless of the list, and `deploy` is always
 * denied by the evaluator, so neither appears in the permitted lists.
 */
export const phaseRules: readonly PhaseRule[] = [
  {
    phase: "PRD_INGESTION",
    writablePaths: [".hyperflow/**"],
    permitted: ["read", "edit-hyperflow"],
    approvalRequired: {},
    rule: "PRD ingestion phase writes are limited to .hyperflow/ artifacts"
  },
  {
    phase: "SPEC",
    writablePaths: [".hyperflow/**"],
    permitted: ["read", "edit-hyperflow"],
    approvalRequired: {},
    rule: "spec phase writes are limited to .hyperflow/ artifacts and destructive shell commands are refused"
  },
  {
    phase: "PLANNING",
    writablePaths: [".hyperflow/**"],
    permitted: ["read", "edit-hyperflow"],
    approvalRequired: {},
    rule: "planning phase writes are limited to .hyperflow/ artifacts"
  },
  {
    phase: "REPLANNING",
    writablePaths: [".hyperflow/plans/**", ".hyperflow/decisions/**"],
    permitted: ["read", "edit-hyperflow"],
    approvalRequired: {},
    rule: "re-plan phase writes are limited to .hyperflow/plans and .hyperflow/decisions"
  },
  {
    phase: "IMPLEMENTATION",
    writablePaths: ["**"],
    permitted: implementationOperations,
    approvalRequired: implementationApprovals,
    rule: "implementation phase may edit application code and run operations with the matching grant"
  },
  {
    phase: "BUGFIX",
    writablePaths: ["**"],
    permitted: implementationOperations,
    approvalRequired: implementationApprovals,
    rule: "bugfix phase permits application-code edits only after a regression test reproducing the defect has been observed failing"
  },
  {
    phase: "REFACTOR",
    writablePaths: ["**"],
    permitted: implementationOperations,
    approvalRequired: implementationApprovals,
    rule: "refactor phase permits application-code edits only after characterization tests exist or are confirmed sufficient"
  },
  {
    phase: "VERIFICATION",
    writablePaths: [".hyperflow/verification/**"],
    permitted: ["read", "shell"],
    approvalRequired: {},
    rule: "verification phase is read-only for application code and writes only verification artifacts"
  },
  {
    phase: "RELEASE",
    writablePaths: [".hyperflow/**", ".github/workflows/**", ".gitlab-ci.yml"],
    permitted: ["read", "edit-hyperflow"],
    approvalRequired: {},
    rule: "release phase generates CI and release artifacts only and never deploys"
  }
];

const phaseRuleByName = new Map<PermissionPhase, PhaseRule>(phaseRules.map((row) => [row.phase, row]));

/**
 * Maps the 21 workflow phases onto the nine phase-table rows. BUGFIX and
 * REFACTOR are workflow modes rather than state-machine phases, so they are
 * accepted directly by `evaluatePermission` as well.
 */
export function permissionPhaseFor(phase: WorkflowPhase | PermissionPhase): PermissionPhase | "BLOCKED" {
  if (phase === "BLOCKED") return "BLOCKED";
  if (phaseRuleByName.has(phase as PermissionPhase)) return phase as PermissionPhase;

  switch (phase) {
    case "EMPTY":
    case "INITIALIZED":
    case "STACK_UNKNOWN":
    case "STACK_SELECTED":
      return "PRD_INGESTION";
    case "PRD_CAPTURED":
    case "PRD_ATOMIZED":
    case "SPEC_DRAFTED":
    case "SPEC_BLOCKED":
    case "SPEC_CONFIRMED":
      return "SPEC";
    case "PLAN_DRAFTED":
    case "PLAN_CONFIRMED":
      return "PLANNING";
    case "PLAN_REJECTED":
      return "REPLANNING";
    case "TASKS_READY":
    case "TEST_STRATEGY_READY":
    case "IMPLEMENTING":
    case "IMPLEMENTED":
      return "IMPLEMENTATION";
    case "VERIFYING":
    case "VERIFIED":
    case "HANDOFF_READY":
      return "VERIFICATION";
    case "SHIP_READY":
      return "RELEASE";
    default:
      return "PRD_INGESTION";
  }
}

const securityCriticalPattern = /(^|\/)(auth|authn|authz|crypto|security|payment|payments|billing|secrets?|passwords?)(\/|\.|$)|\.env(\.|$)/i;

/** True when a path is one the default posture treats as security-critical. */
export function isSecurityCriticalPath(target: string): boolean {
  return securityCriticalPattern.test(target.replace(/\\/g, "/"));
}

/** Converts a simple glob (`*`, `**`, `?`) to an anchored regular expression. */
function globToRegExp(glob: string): RegExp {
  const normalized = glob.replace(/\\/g, "/").replace(/^\.\//, "");
  if (normalized.endsWith("/**")) {
    const base = normalized.slice(0, -3);
    return new RegExp(`^${escapeRegExp(base)}(?:/.*)?$`);
  }

  let source = "^";
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index] as string;
    if (char === "*") {
      if (normalized[index + 1] === "*") {
        source += ".*";
        index += 1;
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += escapeRegExp(char);
    }
  }
  return new RegExp(`${source}$`);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Matches a project-relative path against a glob. Absolute targets are also
 * tried at every suffix so a host-provided absolute path still matches a
 * project-relative rule.
 */
export function matchesPathGlob(glob: string, target: string): boolean {
  const normalized = target.replace(/\\/g, "/").replace(/^\.\//, "");
  const candidates = [normalized];
  if (normalized.startsWith("/")) {
    const parts = normalized.split("/").filter((part) => part !== "");
    for (let index = 1; index < parts.length; index += 1) {
      candidates.push(parts.slice(index).join("/"));
    }
  }

  const matcher = globToRegExp(glob);
  return candidates.some((candidate) => matcher.test(candidate));
}

function allowed(phase: PermissionPhase, operation: PermissionOperation, target: string, rule: string, reason: string, approvalKind: ApprovalKind | null = null): PermissionVerdict {
  return { allowed: approvalKind === null, reason, approvalKind, phase, operation, target, rule, missingPrecondition: null };
}

function refused(phase: PermissionPhase, operation: PermissionOperation, target: string, rule: string, reason: string, missingPrecondition: string | null = null): PermissionVerdict {
  return { allowed: false, reason, approvalKind: null, phase, operation, target, rule, missingPrecondition };
}

const testPathPattern = /(^|\/)(tests?|__tests__|specs?|e2e|testdata|fixtures)(\/)|\.(test|spec)\.[cm]?[jt]sx?$|_test\.(go|py|rb)$|(^|\/)test_[^/]+\.py$|_spec\.rb$/i;

/**
 * True when a path is test code rather than production code. The bugfix and
 * refactor preconditions gate production edits only: the regression test and
 * the characterization tests have to be written before the gate can open.
 */
export function isTestPath(target: string): boolean {
  return testPathPattern.test(target.replace(/\\/g, "/"));
}

/**
 * Evaluates one operation against the phase table.
 *
 * - Reads are always allowed.
 * - Deploy is always denied, in every phase, with no unblocking grant.
 * - An operation outside the phase's permitted set is refused.
 * - An edit outside the phase's writable paths is refused.
 * - A permitted operation that needs a grant returns `allowed: false` with the
 *   `approvalKind`; the caller may allow it when `hf_has_approval` covers the
 *   target. This keeps the table pure and the grant lookup in one place.
 */
export function evaluatePermission(input: PermissionInput): PermissionVerdict {
  const phase = permissionPhaseFor(input.phase);
  const operation = input.operation;
  const target = input.target;

  if (operation === "read") {
    return { allowed: true, reason: `Read is allowed in ${phase} phase.`, approvalKind: null, phase: phase === "BLOCKED" ? "SPEC" : phase, operation, target, rule: "reads are always allowed", missingPrecondition: null };
  }

  if (operation === "deploy") {
    return refused(
      phase === "BLOCKED" ? "SPEC" : phase,
      operation,
      target,
      "deploy is denied in every phase",
      `Refused: deploy is denied in every phase (target: ${target}). HyperFlow produces release artifacts and instructions and never deploys. Rule: deploy is denied in every phase.`
    );
  }

  if (phase === "BLOCKED") {
    return refused("SPEC", operation, target, "the workflow is BLOCKED", `Refused: ${operation} is not permitted while the workflow is BLOCKED (target: ${target}). Clear the recorded blocker before any write.`);
  }

  const row = phaseRuleByName.get(phase);
  if (row === undefined) {
    return refused(phase, operation, target, "no phase rule", `Refused: ${operation} has no phase rule for ${phase}.`);
  }

  if (!row.permitted.includes(operation)) {
    return refused(phase, operation, target, row.rule, `Refused: ${operation} is not permitted in ${phase} phase (target: ${target}). Rule: ${row.rule}.`);
  }

  if (operation === "edit-app-code" && phase === "BUGFIX" && input.context?.regressionTestObserved !== true && !isTestPath(target)) {
    const precondition = input.context?.missingPrecondition ?? `a regression test${specSuffix(input.context)} observed failing against unmodified code`;
    return refused(
      phase,
      operation,
      target,
      row.rule,
      `Refused: application-code edit in BUGFIX phase (target: ${target}) requires a regression test reproducing the defect to exist and be observed failing. Missing precondition: ${precondition}. Rule: ${row.rule}.`,
      precondition
    );
  }

  if (operation === "edit-app-code" && phase === "REFACTOR" && input.context?.characterizationSufficient !== true && !isTestPath(target)) {
    const precondition = input.context?.missingPrecondition ?? `characterization tests${specSuffix(input.context)} that exist and are judged sufficient`;
    return refused(
      phase,
      operation,
      target,
      row.rule,
      `Refused: application-code edit in REFACTOR phase (target: ${target}) requires characterization tests to exist or be confirmed sufficient. Missing precondition: ${precondition}. Rule: ${row.rule}.`,
      precondition
    );
  }

  if (operation !== "shell" && !row.writablePaths.some((glob) => matchesPathGlob(glob, target))) {
    return refused(
      phase,
      operation,
      target,
      row.rule,
      `Refused: ${operation} target ${target} is outside the writable paths of ${phase} phase (${row.writablePaths.join(", ")}). Rule: ${row.rule}.`
    );
  }

  const securityCritical = operation === "edit-app-code" && isSecurityCriticalPath(target);
  const approvalKind = securityCritical
    ? "security-critical-code"
    : operation === "edit-app-code" && phase === "REFACTOR" && input.context?.changesBehavior === true
      ? "refactor-behavior-change"
      : row.approvalRequired[operation] ?? null;

  if (approvalKind !== null) {
    return allowed(
      phase,
      operation,
      target,
      row.rule,
      `${operation} is permitted in ${phase} phase (target: ${target}) but requires a ${approvalKind} grant covering that target.`,
      approvalKind
    );
  }

  return allowed(phase, operation, target, row.rule, `${operation} is permitted in ${phase} phase (target: ${target}).`);
}

function specSuffix(context: PermissionContext | undefined): string {
  return context?.workflowSpecId === undefined ? "" : ` for ${context.workflowSpecId}`;
}

/** The approval kinds the permission layer can ask for. */
export const permissionApprovalKinds = ApprovalKindSchema.options;
