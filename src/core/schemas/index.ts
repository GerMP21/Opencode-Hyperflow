import { z, toJSONSchema } from "zod";

export const CURRENT_SCHEMA_VERSION = 1;

/**
 * Version of a single telemetry/audit record. Distinct from the state schema
 * version: an audit log is read across releases, so its records carry their
 * own version and a reader refuses one it does not understand.
 */
export const TELEMETRY_EVENT_VERSION = 1;

export const workflowPhases = [
  "EMPTY",
  "INITIALIZED",
  "STACK_UNKNOWN",
  "STACK_SELECTED",
  "PRD_CAPTURED",
  "PRD_ATOMIZED",
  "SPEC_DRAFTED",
  "SPEC_BLOCKED",
  "SPEC_CONFIRMED",
  "PLAN_DRAFTED",
  "PLAN_REJECTED",
  "PLAN_CONFIRMED",
  "TASKS_READY",
  "TEST_STRATEGY_READY",
  "IMPLEMENTING",
  "IMPLEMENTED",
  "VERIFYING",
  "VERIFIED",
  "SHIP_READY",
  "HANDOFF_READY",
  "BLOCKED"
] as const;

export const WorkflowPhaseSchema = z.enum(workflowPhases);
export type WorkflowPhase = z.infer<typeof WorkflowPhaseSchema>;

const isoDateTimeSchema = z.string().datetime({ offset: true });
const nullableStringSchema = z.string().min(1).nullable();

const idPatterns = {
  spec: /^SPEC-(?:\d{4}|BUG-\d{4}|REFACTOR-\d{4})$/,
  question: /^Q-\d{4}$/,
  decision: /^DEC-\d{4}$/,
  plan: /^PLAN-\d{4}$/,
  task: /^TASK-\d{4}$/,
  migration: /^MIG-\d{4}$/,
  workflowRun: /^RUN-[A-Za-z0-9_-]+$/,
  auditEvent: /^AUD-[A-Za-z0-9_-]+$/,
  diagnostic: /^DIAG-[A-Za-z0-9_-]+$/
} as const;

export const SpecIdSchema = z.string().regex(idPatterns.spec);
export const QuestionIdSchema = z.string().regex(idPatterns.question);
export const DecisionIdSchema = z.string().regex(idPatterns.decision);
export const PlanIdSchema = z.string().regex(idPatterns.plan);
export const TaskIdSchema = z.string().regex(idPatterns.task);

/**
 * The evidence gate a bugfix or refactor workflow is currently enforcing.
 *
 * The bugfix command records whether a regression test was observed failing;
 * the refactor command records whether characterization tests exist and are
 * sufficient, plus the behaviour-drift picture that decides whether an
 * approval is still required. Optional so existing state files validate.
 */
export const ActiveChangePreconditionSchema = z.object({
  regressionTestObserved: z.boolean().optional(),
  characterizationSufficient: z.boolean().optional(),
  changesBehavior: z.boolean().optional(),
  approvedBehaviors: z.array(z.string().min(1)).optional(),
  unapprovedBehaviors: z.array(z.string().min(1)).optional()
}).strict();

export const ActiveChangeSchema = z.object({
  mode: z.enum(["bugfix", "refactor"]),
  specId: SpecIdSchema,
  taskId: TaskIdSchema,
  precondition: ActiveChangePreconditionSchema
}).strict();
export type ActiveChange = z.infer<typeof ActiveChangeSchema>;

const artifactRefSchema = z.union([
  SpecIdSchema,
  QuestionIdSchema,
  DecisionIdSchema,
  PlanIdSchema,
  TaskIdSchema
]);

export const ApprovalKindSchema = z.enum([
  "specs",
  "plan",
  "dependency",
  "migration",
  "security-critical-code",
  "delete-files",
  "commit",
  "deploy",
  "refactor-behavior-change",
  "replan"
]);

export type ApprovalKind = z.infer<typeof ApprovalKindSchema>;

export const ApprovalRecordSchema = z.object({
  id: z.string().min(1),
  kind: ApprovalKindSchema,
  status: z.enum(["pending", "approved", "rejected"]),
  requestedAt: isoDateTimeSchema,
  resolvedAt: isoDateTimeSchema.nullable(),
  reason: nullableStringSchema,
  relatedArtifacts: z.array(artifactRefSchema)
}).strict();
export type ApprovalRecord = z.infer<typeof ApprovalRecordSchema>;

export const StateApprovalsSchema = z.object({
  specsApproved: z.boolean(),
  planApproved: z.boolean(),
  dependenciesApproved: z.array(z.string().min(1)),
  records: z.array(ApprovalRecordSchema).default([])
}).strict();

export const QualityGateStatusSchema = z.enum(["pending", "passed", "failed", "skipped", "setup-required"]);

export const QualityGateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  status: QualityGateStatusSchema,
  command: nullableStringSchema,
  required: z.boolean().default(true),
  lastRunAt: isoDateTimeSchema.nullable(),
  details: z.string().nullable().default(null),
  // Gate limits. Optional so gate configurations written before these fields
  // existed still load (defaults are applied by the verifier).
  threshold: z.number().min(0).nullable().optional(),
  maximum: z.number().min(0).nullable().optional(),
  // Measured value the gate was judged against (for example a coverage percentage).
  value: z.number().nullable().optional(),
  // Relative path to the gate's persisted evidence under .hyperflow/verification/.
  evidence: z.string().min(1).nullable().optional(),
  // Elapsed evaluation time in milliseconds.
  durationMs: z.number().int().min(0).nullable().optional()
}).strict();
export type QualityGate = z.infer<typeof QualityGateSchema>;

/**
 * The sixteen PRD quality gates, in evaluation order. This list is the single
 * source of truth used by the verifier, the default gate configuration, and the
 * quality score.
 */
export const gateIds = [
  "stackKnown",
  "specsAtomic",
  "openQuestionsResolved",
  "planApproved",
  "tasksAtomic",
  "testsExist",
  "unitTestsPass",
  "typecheckPasses",
  "lintPasses",
  "coverageMinimum",
  "bddPasses",
  "fuzzSmokePasses",
  "ablationSensitive",
  "securityReviewPasses",
  "specDrift",
  "behaviorDriftForRefactor"
] as const;
export type GateId = (typeof gateIds)[number];

export interface GateDefaults {
  required: boolean;
  threshold: number | null;
  maximum: number | null;
}

export const gateNames: Record<GateId, string> = {
  stackKnown: "Stack known",
  specsAtomic: "Atomic specs",
  openQuestionsResolved: "Open questions resolved",
  planApproved: "Plan approved",
  tasksAtomic: "Atomic tasks",
  testsExist: "Tests exist",
  unitTestsPass: "Unit tests pass",
  typecheckPasses: "Type check passes",
  lintPasses: "Lint passes",
  coverageMinimum: "Coverage minimum",
  bddPasses: "BDD passes",
  fuzzSmokePasses: "Fuzz smoke passes",
  ablationSensitive: "Ablation sensitive",
  securityReviewPasses: "Security review passes",
  specDrift: "Spec drift",
  behaviorDriftForRefactor: "Behavior drift for refactor"
};

/**
 * PRD section 17 defaults: fourteen required gates; coverageMinimum (threshold
 * 80) and bddPasses are optional, and the two drift gates have a zero maximum.
 */
export const defaultGateSettings: Record<GateId, GateDefaults> = {
  stackKnown: { required: true, threshold: null, maximum: null },
  specsAtomic: { required: true, threshold: null, maximum: null },
  openQuestionsResolved: { required: true, threshold: null, maximum: null },
  planApproved: { required: true, threshold: null, maximum: null },
  tasksAtomic: { required: true, threshold: null, maximum: null },
  testsExist: { required: true, threshold: null, maximum: null },
  unitTestsPass: { required: true, threshold: null, maximum: null },
  typecheckPasses: { required: true, threshold: null, maximum: null },
  lintPasses: { required: true, threshold: null, maximum: null },
  coverageMinimum: { required: false, threshold: 80, maximum: null },
  bddPasses: { required: false, threshold: null, maximum: null },
  fuzzSmokePasses: { required: true, threshold: null, maximum: null },
  ablationSensitive: { required: true, threshold: null, maximum: null },
  securityReviewPasses: { required: true, threshold: null, maximum: null },
  specDrift: { required: true, threshold: null, maximum: 0 },
  behaviorDriftForRefactor: { required: true, threshold: null, maximum: 0 }
};

export const StateSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  phase: WorkflowPhaseSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  project: z.object({
    name: z.string().min(1),
    root: z.string().min(1),
    languages: z.array(z.string().min(1)),
    frameworks: z.array(z.string().min(1)),
    packageManager: nullableStringSchema,
    ci: nullableStringSchema,
    stackStatus: z.enum(["unknown", "detected", "selected"])
  }).strict(),
  activePlanId: PlanIdSchema.nullable(),
  currentTaskId: TaskIdSchema.nullable(),
  /**
   * The bugfix or refactor workflow currently in progress, when one is active.
   * Optional so state files written before these workflows existed still load.
   */
  activeChange: ActiveChangeSchema.optional(),
  approvals: StateApprovalsSchema,
  artifactCounters: z.object({
    spec: z.number().int().min(0),
    question: z.number().int().min(0),
    decision: z.number().int().min(0),
    plan: z.number().int().min(0)
  }).strict(),
  gates: z.record(z.string().min(1), QualityGateStatusSchema),
  metrics: z.object({
    tasksCompleted: z.number().int().min(0),
    /** Tasks that ended in failure. Recorded by the scheduler and the task lifecycle. */
    tasksFailed: z.number().int().min(0).optional(),
    /** Tasks that ended blocked, for example by an unreconciled merge conflict. */
    tasksBlocked: z.number().int().min(0).optional(),
    /** Bugfix workflows that completed, counted apart from ordinary tasks. */
    bugfixesCompleted: z.number().int().min(0).optional(),
    /** Refactor workflows that completed, counted apart from ordinary tasks. */
    refactorsCompleted: z.number().int().min(0).optional(),
    repairLoops: z.number().int().min(0),
    fuzzRuns: z.number().int().min(0),
    ablationRuns: z.number().int().min(0),
    planVersions: z.number().int().min(0)
  }).strict()
}).strict();
export type State = z.infer<typeof StateSchema>;

export const SpecFrontmatterSchema = z.object({
  id: SpecIdSchema,
  title: z.string().min(1),
  type: z.enum(["feature", "bugfix", "refactor", "constraint", "non_goal", "quality"]),
  status: z.enum(["draft", "confirmed", "implemented", "verified"]),
  source: nullableStringSchema,
  related_questions: z.array(QuestionIdSchema),
  related_decisions: z.array(DecisionIdSchema),
  acceptance_criteria: z.array(z.string().min(1)),
  edge_cases: z.array(z.string().min(1)),
  /** The registered repository this spec belongs to; the primary when absent. */
  repo: z.string().min(1).optional()
}).strict();
export type SpecFrontmatter = z.infer<typeof SpecFrontmatterSchema>;

export const QuestionFrontmatterSchema = z.object({
  id: QuestionIdSchema,
  title: z.string().min(1),
  status: z.enum(["unresolved", "resolved", "deferred"]),
  blocks: z.array(z.union([PlanIdSchema, SpecIdSchema, TaskIdSchema])),
  reason: nullableStringSchema,
  answer: nullableStringSchema,
  resolved_by: DecisionIdSchema.nullable()
}).strict();
export type QuestionFrontmatter = z.infer<typeof QuestionFrontmatterSchema>;

export const DecisionFrontmatterSchema = z.object({
  id: DecisionIdSchema,
  title: z.string().min(1),
  status: z.enum(["proposed", "accepted", "rejected", "superseded"]),
  context: nullableStringSchema,
  decision: nullableStringSchema,
  consequences: z.array(z.string().min(1)),
  related_specs: z.array(SpecIdSchema),
  resolved_questions: z.array(QuestionIdSchema),
  supersedes: z.array(DecisionIdSchema)
}).strict();
export type DecisionFrontmatter = z.infer<typeof DecisionFrontmatterSchema>;

export const PlanFrontmatterSchema = z.object({
  id: PlanIdSchema,
  title: z.string().min(1),
  status: z.enum(["draft", "rejected", "confirmed", "active", "completed", "superseded"]),
  version: z.number().int().min(1),
  related_specs: z.array(SpecIdSchema),
  related_decisions: z.array(DecisionIdSchema),
  blocked_by: z.array(QuestionIdSchema),
  /** The plan this one supersedes, so a re-plan keeps a readable chain. */
  supersedes: PlanIdSchema.nullable().optional(),
  /**
   * Declared task dependencies, keyed by spec id. An entry with an empty list
   * declares independence; a missing map is "not declared", not "independent".
   */
  task_dependencies: z.record(SpecIdSchema, z.array(SpecIdSchema)).optional(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema
}).strict();
export type PlanFrontmatter = z.infer<typeof PlanFrontmatterSchema>;

export const TaskSchema = z.object({
  id: TaskIdSchema,
  title: z.string().min(1),
  description: z.string().min(1),
  type: z.enum(["implementation", "scaffolding", "test", "documentation"]),
  priority: z.enum(["low", "medium", "high"]),
  status: z.enum(["pending", "in_progress", "blocked", "failed", "passed", "skipped", "completed"]),
  planId: PlanIdSchema,
  specIds: z.array(SpecIdSchema),
  decisionIds: z.array(DecisionIdSchema),
  dependencies: z.array(TaskIdSchema),
  expectedTests: z.array(z.string().min(1)),
  risk: z.enum(["low", "medium", "high"]),
  parallelizable: z.boolean(),
  acceptanceCriteria: z.array(z.string().min(1)),
  filesLikelyTouched: z.array(z.string().min(1)),
  related_specs: z.array(SpecIdSchema),
  related_decisions: z.array(DecisionIdSchema),
  depends_on: z.array(TaskIdSchema),
  blocked_by: z.array(QuestionIdSchema),
  files: z.array(z.string().min(1)),
  testRefs: z.array(z.string().min(1)),
  /** The registered repository this task belongs to, when the project is a workspace. */
  repo: z.string().min(1).nullable().optional()
}).strict();
export type Task = z.infer<typeof TaskSchema>;

export const TasksFileSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  tasks: z.array(TaskSchema),
  blocked: z.array(TaskIdSchema),
  completed: z.array(TaskIdSchema),
  /**
   * True when the graph was generated from a plan that declared dependencies.
   * A graph without this marker carries no dependency information, so the
   * scheduler cannot treat its empty dependency lists as independence.
   */
  dependenciesDeclared: z.boolean().optional()
}).strict();
export type TasksFile = z.infer<typeof TasksFileSchema>;

const commandMapSchema = z.record(z.string().min(1), z.string().min(1));

export const TestMapSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  language: nullableStringSchema,
  framework: nullableStringSchema,
  packageManager: nullableStringSchema,
  unit: nullableStringSchema,
  integration: nullableStringSchema,
  bdd: nullableStringSchema,
  property: nullableStringSchema,
  fuzz: nullableStringSchema,
  coverage: nullableStringSchema,
  lint: nullableStringSchema,
  typecheck: nullableStringSchema,
  /** The browser end-to-end command, when the project already has one. */
  browser: nullableStringSchema.optional(),
  /** The detected browser framework, recorded apart from the command. */
  browserFramework: nullableStringSchema.optional(),
  /** The registered repository that owns the browser suite, when it is not the primary. */
  browserRepo: nullableStringSchema.optional(),
  commands: commandMapSchema,
  missingDependencies: z.array(z.string().min(1))
}).strict();
export type TestMap = z.infer<typeof TestMapSchema>;

export const QualityGatesSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  gates: z.array(QualityGateSchema)
}).strict();
export type QualityGates = z.infer<typeof QualityGatesSchema>;

export const QualityReportSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  overall: z.enum(["passed", "failed", "warning"]).nullable(),
  gates: z.array(QualityGateSchema),
  failures: z.array(z.string().min(1)),
  warnings: z.array(z.string().min(1)),
  recommendations: z.array(z.string().min(1)),
  logs: z.record(z.string().min(1), z.string().min(1)),
  generatedAt: isoDateTimeSchema.nullable()
}).strict();
export type QualityReport = z.infer<typeof QualityReportSchema>;

export const WorkflowRunSchema = z.object({
  id: z.string().regex(idPatterns.workflowRun),
  command: z.string().min(1),
  phaseBefore: WorkflowPhaseSchema,
  phaseAfter: WorkflowPhaseSchema,
  startedAt: isoDateTimeSchema,
  finishedAt: isoDateTimeSchema.nullable(),
  status: z.enum(["running", "succeeded", "failed", "cancelled"]),
  relatedArtifacts: z.array(artifactRefSchema)
}).strict();
export type WorkflowRun = z.infer<typeof WorkflowRunSchema>;

export const AuditEventSchema = z.object({
  id: z.string().regex(idPatterns.auditEvent),
  runId: z.string().regex(idPatterns.workflowRun).nullable(),
  event: z.string().min(1),
  phase: WorkflowPhaseSchema,
  occurredAt: isoDateTimeSchema,
  actor: z.enum(["user", "agent", "tool", "system"]),
  /** Present on every record written by this release; older records read as version 1. */
  version: z.number().int().min(1).optional(),
  details: z.record(z.string().min(1), z.unknown())
}).strict();
export type AuditEvent = z.infer<typeof AuditEventSchema>;

export const MigrationRecordSchema = z.object({
  id: z.string().regex(idPatterns.migration),
  fromVersion: z.number().int().min(1),
  toVersion: z.number().int().min(1),
  name: z.string().min(1),
  appliedAt: isoDateTimeSchema,
  status: z.enum(["applied", "failed", "recovered"]),
  diagnostics: z.array(z.string().min(1))
}).strict();
export type MigrationRecord = z.infer<typeof MigrationRecordSchema>;

export const DiagnosticSeveritySchema = z.enum(["info", "warning", "error"]);
export const DiagnosticSchema = z.object({
  id: z.string().regex(idPatterns.diagnostic),
  severity: DiagnosticSeveritySchema,
  code: z.string().min(1),
  message: z.string().min(1),
  path: z.string().min(1),
  artifactId: artifactRefSchema.nullable(),
  createdAt: isoDateTimeSchema
}).strict();
export type Diagnostic = z.infer<typeof DiagnosticSchema>;

export const schemaRegistry = {
  state: StateSchema,
  spec: SpecFrontmatterSchema,
  question: QuestionFrontmatterSchema,
  decision: DecisionFrontmatterSchema,
  plan: PlanFrontmatterSchema,
  tasks: TasksFileSchema,
  testMap: TestMapSchema,
  qualityGates: QualityGatesSchema,
  qualityReport: QualityReportSchema,
  approval: ApprovalRecordSchema,
  workflowRun: WorkflowRunSchema,
  auditEvent: AuditEventSchema,
  migrationRecord: MigrationRecordSchema,
  diagnostic: DiagnosticSchema
} as const;

export type SchemaName = keyof typeof schemaRegistry;

export function jsonSchemaFor(name: SchemaName): unknown {
  return toJSONSchema(schemaRegistry[name], { io: "input" });
}

export function createInitialState(projectName: string, now = new Date().toISOString()): State {
  return {
    version: CURRENT_SCHEMA_VERSION,
    phase: "INITIALIZED",
    createdAt: now,
    updatedAt: now,
    project: {
      name: projectName,
      root: ".",
      languages: [],
      frameworks: [],
      packageManager: null,
      ci: null,
      stackStatus: "unknown"
    },
    activePlanId: null,
    currentTaskId: null,
    approvals: {
      specsApproved: false,
      planApproved: false,
      dependenciesApproved: [],
      records: []
    },
    artifactCounters: {
      spec: 0,
      question: 0,
      decision: 0,
      plan: 0
    },
    gates: {},
    metrics: {
      tasksCompleted: 0,
      tasksFailed: 0,
      tasksBlocked: 0,
      repairLoops: 0,
      fuzzRuns: 0,
      ablationRuns: 0,
      planVersions: 0
    }
  };
}

export function validateFilenameId(filename: string, id: string): boolean {
  const markdownName = filename.endsWith(".md") ? filename.slice(0, -3) : filename;
  return markdownName === id;
}
