# Schemas and Data Contracts

> **Status: 1.0.0-rc — HyperFlow v1.0 release candidate on OpenCode 2.**
> This page describes the artifact and record formats shipped in package version `1.0.0-rc`.
> The **Current shipped state** section at the end states what the package writes today.
> Change record: `openspec/changes/archive/2026-11-24-v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

Every HyperFlow artifact is a file under `.hyperflow/`, readable without the host, committable, and diffable. This page is the field-level contract: what each file contains, which values are legal, what a migration does, and what happens when a file cannot be read.

## How to read this page

- **Present tense describes the shipped contract.** A section about a future capability is labelled explicitly.
- **Schema version 1** is the on-disk workflow state version: `state.json`, `tasks.json`, `test-map.json`, `quality-gates.json`, and `quality-report.json` carry `1`. The workspace manifest is a separate file at version 1; the telemetry, fuzz, scheduler, and ablation records version their own formats at `1`.
- **Field names are part of the contract.** The tool layer, the gates, and the commands read these names; renaming a field is a breaking change.
- **Validation happens on read and on write.** A JSON artifact is parsed against its zod schema before it is trusted, and again before it replaces an older file.
- **Markdown artifacts are frontmatter plus body.** The frontmatter is validated; the body is prose the model may write.

## Deterministic identifiers

Identifiers are allocated from the artifact counters plus the IDs already on disk, so the same project history produces the same sequence.

| Type | Pattern | Example |
|---|---|---|
| Spec | `SPEC-NNNN` | `SPEC-0001` |
| Bug spec | `SPEC-BUG-NNNN` | `SPEC-BUG-0001` |
| Refactor spec | `SPEC-REFACTOR-NNNN` | `SPEC-REFACTOR-0001` |
| Question | `Q-NNNN` | `Q-0001` |
| Decision | `DEC-NNNN` | `DEC-0001` |
| Plan | `PLAN-NNNN` | `PLAN-0001` |
| Task | `TASK-NNNN` | `TASK-0001` |
| Migration | `MIG-NNNN` | `MIG-0001` |
| Workflow run | `RUN-<alphanumeric>` | `RUN-abc123` |
| Audit event | `AUD-<alphanumeric>` | `AUD-xyz789` |
| Diagnostic | `DIAG-<alphanumeric>` | `DIAG-err001` |

Two rules hold everywhere:

1. **Filename and ID agree.** For Markdown artifacts, the filename without `.md` equals the frontmatter `id`.
2. **Task IDs stay `TASK-####`.** The PRD's task sample uses `HF-001`; the project keeps its existing `TASK-####` scheme rather than migrating every artifact for a documentation sample (decision D8). Only new tasks follow the existing scheme; nothing is renumbered.

## `state.json` — schema v1

**File**: `.hyperflow/state.json` — the single source of truth for phase, approvals, counters, gate status, and metrics.

```ts
interface State {
  version: 1;
  phase: WorkflowPhase;                 // exactly one of the 21 phases
  createdAt: string;
  updatedAt: string;
  project: {
    name: string;
    root: string;
    languages: string[];
    frameworks: string[];
    packageManager: string | null;
    ci: string | null;
    stackStatus: "unknown" | "detected" | "selected";
  };
  activePlanId: PlanId | null;
  currentTaskId: TaskId | null;
  activeChange?: {
    mode: "bugfix" | "refactor";
    specId: string;
    taskId: TaskId;
    precondition: { regressionTestObserved?: boolean; characterizationSufficient?: boolean; changesBehavior?: boolean };
  };
  approvals: {
    specsApproved: boolean;
    planApproved: boolean;
    dependenciesApproved: string[];
    records: ApprovalRecord[];
  };
  artifactCounters: { spec: number; question: number; decision: number; plan: number };
  gates: Record<string, QualityGateStatus>;
  metrics: {
    tasksCompleted: number;
    tasksFailed?: number;
    tasksBlocked?: number;
    bugfixesCompleted?: number;
    refactorsCompleted?: number;
    repairLoops: number;
    fuzzRuns: number;
    ablationRuns: number;
    planVersions: number;
  };
}
```

Multi-repository data is **not** in this file. It lives in `.hyperflow/workspace.json`, manifest version 1:

```ts
interface WorkspaceManifest {
  version: 1;
  repositories: Array<{
    name: string;                 // stable id; Task.repo references it
    path: string;                 // repository root, relative to the project
    role: "primary" | "secondary";
    stack: {
      status: "detected" | "unknown";
      languages: string[];
      frameworks: string[];
      packageManager: string | null;
      testRunners: string[];
      buildTools: string[];
      missingDependencies: string[];
      evidence: string[];
      packages?: string[];
    } | null;
  }>;
}
```

| Rule | Behaviour |
|---|---|
| Single-repository project | No manifest is required; the root repository is implicit and primary. |
| Primary repository | Exactly one repository is primary; it holds `.hyperflow/` and the aggregate quality report. |
| Duplicate registration | Registering the same path twice is refused; the manifest is unchanged. |
| Unknown repository | A task naming a repository absent from the manifest is refused at execution. |
| Task binding | A generated task binds the repository its spec declares, or the primary repository when it declares none. An unregistered name is refused. |
| Detection | Stacks are detected per repository and never merged into one project-wide answer. `/hf-init` detects every registered repository and persists the result with the manifest; a repository that cannot be read is reported without discarding the others. |
| Gate roll-up | `/hf-verify` writes each run's gate record, then the aggregate report at `.hyperflow/verification/workspace-gates.json` in the primary repository. A single-repository project produces no roll-up. |

### Workspace gate roll-up — `.hyperflow/verification/workspace-gates.json`

```ts
interface WorkspaceGateReport {
  version: 1;
  primaryRepository: string;
  repositories: Array<{
    repository: string;
    path: string;
    role: "primary" | "secondary";
    gates: QualityGate[];
    summary: { passed: number; failed: number; pending: number; skipped: number; setupRequired: number };
    evidencePath: string | null;   // that repository's own gate record
  }>;
  summary: { passed: number; failed: number; pending: number; skipped: number; setupRequired: number };
}
```

The roll-up is written by `/hf-verify` in the primary repository. Every gate stays attributed to the repository that produced it; a repository that recorded no gates is still listed, with an empty summary, so its absence is visible rather than silent.

## Phases and transitions

The workflow has exactly 21 phases. `state.phase` holds one of them at a time, and only the workflow kernel writes it.

| # | Phase | Entered when | Canonical next |
|---|---|---|---|
| 1 | `EMPTY` | A state file has not been initialised | `INITIALIZED` |
| 2 | `INITIALIZED` | Init created the state tree | `STACK_UNKNOWN` or `STACK_SELECTED` |
| 3 | `STACK_UNKNOWN` | No stack could be detected and none was answered | `STACK_SELECTED` |
| 4 | `STACK_SELECTED` | A stack is detected or chosen | `PRD_CAPTURED` |
| 5 | `PRD_CAPTURED` | A PRD was ingested and indexed | `PRD_ATOMIZED` |
| 6 | `PRD_ATOMIZED` | Sections were extracted into atomic artifacts | `SPEC_DRAFTED` |
| 7 | `SPEC_DRAFTED` | Atomic specs were written | `SPEC_CONFIRMED` or `SPEC_BLOCKED` |
| 8 | `SPEC_BLOCKED` | Open questions prevent spec confirmation | back to `SPEC_DRAFTED` once resolved |
| 9 | `SPEC_CONFIRMED` | The specs approval is recorded | `PLAN_DRAFTED` |
| 10 | `PLAN_DRAFTED` | A plan version was written | `PLAN_CONFIRMED` or `PLAN_REJECTED` |
| 11 | `PLAN_REJECTED` | The plan was rejected with feedback | back to `PLAN_DRAFTED` as a new version |
| 12 | `PLAN_CONFIRMED` | The plan approval is recorded | `TASKS_READY` |
| 13 | `TASKS_READY` | The task graph was written | `TEST_STRATEGY_READY` |
| 14 | `TEST_STRATEGY_READY` | The test map was written | `IMPLEMENTING` |
| 15 | `IMPLEMENTING` | Implementation preconditions hold | `IMPLEMENTED` |
| 16 | `IMPLEMENTED` | Every task is terminal | `VERIFYING` |
| 17 | `VERIFYING` | Verification started | `VERIFIED` |
| 18 | `VERIFIED` | Every required gate passes | `SHIP_READY` |
| 19 | `SHIP_READY` | Release artifacts were produced | `HANDOFF_READY` |
| 20 | `HANDOFF_READY` | The handoff was written | terminal |
| 21 | `BLOCKED` | State is unrecoverable, or a refused operation leaves no legal path | recovery to the phase it blocked from |

### Legal transitions

The kernel holds a **legal transition table**. A transition that is not in the table is refused — the table is an allowlist, not a list of exceptions.

What the table declares:

1. The forward edges of the canonical chain, in the order above, with no phase skipped.
2. Branch edges into `SPEC_BLOCKED`, `PLAN_REJECTED`, and `BLOCKED`, and the recovery edges out of them.
3. The edges that entry preconditions guard: `TEST_STRATEGY_READY → IMPLEMENTING` requires a known stack, approved specs, an approved plan, a current task, and the dependency approvals the task declares.
4. No edge may skip a phase. There is no shortcut from a drafted artifact to a shipped one.

### Refused transitions

These are always refused, and the refusal is recorded with the attempted target phase:

| From | To | Why it is refused |
|---|---|---|
| `SPEC_DRAFTED` | `IMPLEMENTING` | Specs are not confirmed; implementation would run without an approved contract. |
| `PLAN_DRAFTED` | `SHIP_READY` | A drafted plan is not an approved, executed, verified plan. |
| `PLAN_REJECTED` | `TASKS_READY` | A rejected plan cannot produce a task graph. |
| `IMPLEMENTING` | `SHIP_READY` | Implementation is not verification. |
| `BLOCKED` | `SHIP_READY` | A blocked project cannot ship, whatever else is recorded. |
| `STACK_UNKNOWN` | `PLAN_DRAFTED` | Planning without a known stack produces a plan that cannot be executed. |

Refusal behaviour:

- The phase is unchanged.
- The caller receives the current phase, the blocking reasons, and the next legal action.
- The audit log records the refusal, the attempted target, and the requesting command.
- Nothing is written, so repeating the same invocation reports the same blockers.

## Approvals

Ten approval kinds exist. Each is requestable, and each grant is recorded durably in `state.json`, so it survives a restart and a new session.

| Kind | Enum value | Requested when | Covers |
|---|---|---|---|
| Accept atomic specs | `specs` | Specs are ready to leave draft | The spec set |
| Accept architecture plan | `plan` | A plan version should become active | The plan version |
| Activate re-planned plan | `replan` | A new plan version replaces an active one | The new version and its predecessor |
| Install dependency | `dependency` | A package, SDK, or tool must be added | The named dependencies |
| Run migration | `migration` | A state or data migration must run | The migration target |
| Modify security-critical code | `security-critical-code` | Auth, crypto, permissions, or secret handling changes | The named paths |
| Delete files | `delete-files` | Files must be removed | The named paths |
| Commit changes | `commit` | A commit should be created | The staged change set |
| Deploy | `deploy` | Never sufficient — deploy stays denied | Nothing; recorded for audit only |
| Allow behavior change during refactor | `refactor-behavior-change` | A refactor changes observable behavior | The named behavior and paths |

### Approval record

```ts
interface ApprovalRecord {
  id: string;
  kind: ApprovalKind;
  status: "pending" | "approved" | "rejected";
  requestedAt: string;                // ISO 8601
  resolvedAt: string | null;          // ISO 8601
  reason: string | null;
  relatedArtifacts: string[];         // SPEC/Q/DEC/PLAN/TASK ids
}
```

Durability and scope rules:

- A grant covers the resources it names. The same operation against another path is refused and names the missing coverage.
- The covered resources live in `.hyperflow/approval-scopes.json`, keyed by approval id; the `records` array is the durable evidence.
- The boolean shortcuts (`specsApproved`, `planApproved`, `dependenciesApproved`) remain for fast reads.
- `replan` is distinct from `plan`: approving a plan for the first time and replacing an active plan are different decisions.
- `deploy` may be requested and recorded, but it never enables a deployment. Release produces artifacts and instructions only.

## Gates and metrics

### Gate status values

```ts
type QualityGateStatus =
  | "pending"
  | "passed"
  | "failed"
  | "skipped"
  | "setup-required";
```

`setup-required` means the gate could not run because its tooling or configuration is absent. It is not `failed`, it is not `passed`, and it names the missing prerequisite. A required gate in `setup-required` still blocks verification and shipping.

### `quality-gates.json`

**File**: `.hyperflow/quality-gates.json`

The file stays an **array** of gate records — decision D9 keeps the code's shape rather than migrating to the PRD's map — and each record gains optional `threshold` and `maximum`.

```ts
interface QualityGatesFile {
  version: 1;
  gates: QualityGate[];
}

interface QualityGate {
  id: string;
  name: string;
  status: QualityGateStatus;
  command: string | null;
  required: boolean;
  threshold?: number;                 // minimum, for measured-percentage gates
  maximum?: number;                   // maximum, for drift gates
  lastRunAt: string | null;           // ISO 8601
  durationMs: number | null;          // elapsed time of the gate's last run
  repo?: string;                      // owning repository id in a multi-repo project
  details: string | null;
}
```

Both `threshold` and `maximum` are optional and user-editable. A project whose file predates them loads with the documented defaults.

### The 16 gates

| Gate | Required | Limit | Judged from |
|---|---|---|---|
| `stackKnown` | yes | — | Detected or selected stack in state |
| `specsAtomic` | yes | — | Required spec content, not file presence |
| `openQuestionsResolved` | yes | — | Question records with status `unresolved` |
| `planApproved` | yes | — | Recorded plan approval |
| `tasksAtomic` | yes | — | Task records with a done condition and dependency data |
| `testsExist` | yes | — | Test map plus referenced test files |
| `unitTestsPass` | yes | — | Unit test run and its log |
| `typecheckPasses` | yes | — | Typecheck run and its log |
| `lintPasses` | yes | — | Lint run and its log |
| `coverageMinimum` | no | `threshold: 80` | Parsed coverage percentage compared with the threshold |
| `bddPasses` | no | — | BDD run, when configured |
| `fuzzSmokePasses` | yes | — | Fuzz smoke run and its recorded failures |
| `ablationSensitive` | yes | — | Per-mutant sensitivity result |
| `securityReviewPasses` | yes | — | Read-only security review artifact |
| `specDrift` | yes | `maximum: 0` | Drifting items compared with the maximum |
| `behaviorDriftForRefactor` | yes | `maximum: 0` | Behavior-drift findings compared with the maximum |

Comparison rules:

- Coverage is **parsed from the coverage output**. If no percentage can be extracted, the gate does not pass, the reason is recorded, and the raw output is kept as evidence.
- A drift gate whose maximum is `0` fails on a single drifting item and names it.
- `coverageMinimum` is non-required by default: it is reported, and a below-threshold value blocks shipping only if the project marks it required.

### `quality-report.json`

**File**: `.hyperflow/quality-report.json`

```ts
interface QualityReport {
  version: 1;
  overall: "passed" | "failed" | "warning" | null;
  gates: QualityGate[];               // one record for every evaluated gate
  failures: string[];                 // required gates that did not pass
  warnings: string[];                 // non-required gates that did not pass
  recommendations: string[];          // next action per failure
  logs: Record<string, string>;       // gate id → evidence path
  generatedAt: string | null;
}
```

Rules:

- All 16 gates appear, including gates that could not run. A gate is never silently omitted.
- A required gate that fails lands in `failures`; a non-required gate that fails lands in `warnings` and still appears in `gates`.
- Every entry in `logs` points to a file that exists and contains that gate's output.
- The report is written by verification and read by `/hf-ship`; ship refuses while a required gate is not passing.
- In a multi-repository project the report is written in the primary repository, each gate record names the repository it came from, and the overall status reflects the worst required-gate outcome across repositories.

## `tasks.json`

**File**: `.hyperflow/tasks.json`

```ts
interface TasksFile {
  version: 1;
  tasks: Task[];
  blocked: TaskId[];
  completed: TaskId[];
  dependenciesDeclared?: boolean;     // true when generated from a declared plan
}

interface Task {
  id: string;                         // TASK-NNNN
  title: string;
  description: string;
  type: "implementation" | "scaffolding" | "test" | "documentation";
  priority: "low" | "medium" | "high";
  status: "pending" | "in_progress" | "blocked" | "failed" | "passed" | "skipped" | "completed";
  planId: string;
  repo?: string | null;               // optional registered workspace repository; primary when absent
  specIds: string[];
  decisionIds: string[];
  dependencies: string[];             // populated from the plan, never assumed empty
  expectedTests: string[];
  risk: "low" | "medium" | "high";
  parallelizable: boolean;            // derived, not asserted
  acceptanceCriteria: string[];       // the task's done condition
  filesLikelyTouched: string[];
  related_specs: string[];
  related_decisions: string[];
  depends_on: string[];
  blocked_by: string[];               // Q-NNNN
  files: string[];
  testRefs: string[];
}
```

Rules:

| Field | Contract |
|---|---|
| `repo` | Names a repository in the workspace manifest. A task without a repository is assigned the primary one; a task naming an unregistered repository is refused. Generated tasks bind the spec's `repo` when it declares one. |
| `dependencies` | Written from the plan's `task_dependencies`, mapped from spec ids to task ids. A dependency on an unknown task, or a cycle, rejects the graph and preserves the previous one. `/hf-tasks` refuses a multi-task plan that declares no dependencies rather than writing a flat graph. |
| `parallelizable` | Derived from declared dependencies plus file overlap. It is a stored snapshot for reporting, never the scheduling decision: an incomplete dependency or an overlapping file set overrides it. |
| `acceptanceCriteria` | The done condition. An empty list fails `tasksAtomic`. |
| Task status | Set by the task-lifecycle tools, not by the model directly. Completion requires recorded red-phase evidence; exceeding the repair bound marks the task `blocked`. |
| `dependenciesDeclared` | Set by `/hf-tasks` when the plan declared dependencies. Without it, an all-empty graph carries no dependency information and the scheduler serialises its tasks instead of inferring independence. |

## `test-map.json`

**File**: `.hyperflow/test-map.json`

```ts
interface TestMap {
  version: 1;
  language: string | null;
  framework: string | null;
  packageManager: string | null;
  unit: string | null;
  integration: string | null;
  bdd: string | null;
  property: string | null;
  fuzz: string | null;
  coverage: string | null;
  lint: string | null;
  typecheck: string | null;
  browser: string | null;             // optional browser E2E command
  commands: Record<string, string>;
  missingDependencies: string[];
}
```

Browser end-to-end rules:

- An existing browser E2E framework and command are recorded as they are.
- When no framework is present, the slot still records the command that would run the suite and marks it as requiring setup, and the missing package goes into `missingDependencies`. Nothing is installed without an approval.
- The browser gate reports `setup-required` when the slot is empty, and fails when a configured suite fails. A failure is never downgraded to `setup-required`.
- The slot is optional everywhere: a project without browsers completes the full workflow.

## Markdown artifacts

All Markdown artifacts are YAML frontmatter plus a body. The frontmatter is validated; the body carries the prose the model writes.

### Spec — `.hyperflow/specs/SPEC-NNNN.md`

```yaml
---
id: SPEC-0001
title: User authentication via email and password
type: feature
status: confirmed
source: PRD section 3.2
related_questions: [Q-0001]
related_decisions: [DEC-0001]
acceptance_criteria:
  - Users can register with email and password
  - Login returns a JWT
edge_cases:
  - Duplicate email returns 409
---
```

| Field | Values |
|---|---|
| `type` | `feature`, `bugfix`, `refactor`, `constraint`, `non_goal`, `quality` |
| `status` | `draft`, `confirmed`, `implemented`, `verified` |
| `repo` | Optional registered workspace repository. The task generated from this spec binds it; when absent, the primary repository is used. An unregistered name is refused |
| ID prefixes | `SPEC-`, `SPEC-BUG-`, `SPEC-REFACTOR-` for the three origins |

`specsAtomic` judges the artifact's content, not its existence: a spec without acceptance criteria fails the gate and is named.

### Question — `.hyperflow/questions/Q-NNNN.md`

```yaml
---
id: Q-0001
title: Which database should we use?
status: unresolved
blocks: [PLAN-0001, SPEC-0002]
reason: Affects plan architecture
answer: null
resolved_by: null
---
```

| Field | Values |
|---|---|
| `status` | `unresolved`, `resolved`, `deferred` |
| `blocks` | PLAN, SPEC, or TASK ids that cannot proceed while the question is open |

`deferred` is only legal for a question classified low risk. A question that blocks specs, stack selection, or a required approval stays `unresolved` until answered, and the attempt to defer it is refused with the reason.

### Decision — `.hyperflow/decisions/DEC-NNNN.md`

```yaml
---
id: DEC-0002
title: Use PostgreSQL as primary database
status: accepted
context: Need ACID compliance and JSON support
decision: PostgreSQL 15 with connection pooling
consequences:
  - Requires PostgreSQL expertise
  - JSONB allows schema evolution
related_specs: [SPEC-0001]
resolved_questions: [Q-0001]
supersedes: [DEC-0001]
---
```

| Field | Values |
|---|---|
| `status` | `proposed`, `accepted`, `rejected`, `superseded` |
| `supersedes` | Populated when a new decision contradicts an accepted one |

Supersede rules: the new decision names the earlier decision in `supersedes`; the earlier decision is marked `superseded`; both records stay on disk. Decisions are never rewritten or deleted. Two non-conflicting decisions coexist with empty `supersedes`.

### Plan — `.hyperflow/plans/PLAN-NNNN.md`

```yaml
---
id: PLAN-0002
title: MVP Implementation (re-planned)
status: draft
version: 2
supersedes: PLAN-0001
related_specs: [SPEC-0001, SPEC-0002]
related_decisions: [DEC-0001, DEC-0002]
blocked_by: []
task_dependencies:
  SPEC-0001: []
  SPEC-0002: [SPEC-0001]
createdAt: "2026-01-15T10:00:00Z"
updatedAt: "2026-01-16T09:30:00Z"
---
```

| Field | Values |
|---|---|
| `status` | `draft`, `rejected`, `confirmed`, `active`, `completed`, `superseded` |
| `supersedes` | The plan version this one replaces, or `null` for the first version |
| `version` | Monotonic per project; earlier versions are preserved unmodified |
| `task_dependencies` | One entry per related spec, mapping the spec to the specs that must complete first. An empty list declares independence; a missing map is "not declared", never "independent" |

Rules:

- Exactly one plan version is `active`. The chain of `supersedes` references is traversable back to version 1.
- Writing a new draft does not change the active plan. Activation requires the `plan` or `replan` approval.
- `.hyperflow/active-plan.md` is a regenerated mirror, never an authority.
- `/hf-tasks` refuses a multi-task plan with no `task_dependencies` entry for every spec; it never invents an order from the spec list. A re-plan inherits the predecessor's entries for retained specs and leaves a new spec undeclared until the planner supplies an entry.

## Plan comparison artifact

A re-plan writes a comparison beside the plan versions under `.hyperflow/plans/`. The comparison is computed from the recorded structures of the two versions, never from their prose.

```yaml
---
predecessor: PLAN-0001
successor: PLAN-0002
createdAt: "2026-01-16T09:30:00Z"
---
```

The body must contain these sections, and a section with no change says so rather than being omitted:

| Section | Content |
|---|---|
| Changed assumptions | Assumptions that were added, removed, or modified |
| Risk deltas | Added risks, removed risks, and changed risks, listed separately |
| Spec coverage | Specifications newly covered, no longer covered, and the resulting coverage change |
| Task-graph impact | Tasks added, removed, and re-scoped, by task id |
| Migration steps | What completed work remains valid, what must be redone, and what is abandoned; "no migration required" is stated explicitly when nothing started |

A re-plan that cannot produce its comparison fails without changing the active plan. The feedback that triggered the re-plan is a decision record linked to the new plan version.

## Telemetry artifacts

Telemetry is local-only. Capture, aggregation, and reporting make no network request, and no data leaves the project except by the user's own copy of the files.

### Event store — `.hyperflow/telemetry/`

One append-only JSONL file holds the project's events. Ordinary operation never rewrites or truncates an appended event, and an interrupted append leaves earlier events readable.

```ts
interface TelemetryEvent {
  version: 1;
  id: string;
  type: string;                    // phase.enter, command.invoke, task.complete,
                                   // gate.result, approval.granted, task.repair, ...
  occurredAt: string;              // ISO 8601
  phase: WorkflowPhase | null;
  command: string | null;          // /hf-* name when the event came from a command
  taskId: TaskId | null;
  repo: string | null;
  durationMs: number | null;
  tokensApprox: number | null;     // approximate, never a measured-token claim
  details: Record<string, unknown>;
}
```

### Summary — `.hyperflow/telemetry/summary.json`

```ts
interface TelemetryMeasure {
  name: string;
  value: number | string | null;   // null means it could not be measured
  unit: string;
  reason: string | null;
}

interface TelemetrySummary {
  version: 1;
  generatedAt: string;
  phase: string;
  counters: {
    specsCreated: number;
    questionsResolved: number;
    decisionsRecorded: number;
    planVersions: number;
    tasksCompleted: number;
    repairLoops: number;
    fuzzRuns: number;
    ablationRuns: number;
    events: number;
    approvalsRecorded: number;
  };
  gates: { total: number; passed: number; failed: number; setupRequired: number };
  quality: {
    overall: string | null;
    coverage: number | null;
    ablationSensitivity: string | null;
    fuzzStatus: string | null;
  };
  durations: { firstEventAt: string | null; lastEventAt: string | null; spanMs: number | null };
  questions: {
    speed: TelemetryMeasure[];
    quality: TelemetryMeasure[];
    tokens: TelemetryMeasure[];
    adoption: TelemetryMeasure[];
  };
  unavailable: string[];           // metrics the events cannot determine
  excluded: {
    total: number;
    byReason: {
      unattributable: number;      // no phase or time to tie the event to
      unreadable: number;          // the line could not be parsed
      unsupported: number;         // written under a newer event version
    };
  };
}
```

Rules:

- A metric that cannot be measured is listed in `unavailable` and is not estimated. An empty history reports absence, not zeros.
- An observation that cannot be attributed to a phase, task, or command is excluded and counted in `excluded.byReason`, never estimated.
- Every aggregated value is a `TelemetryMeasure`: a null value carries the reason it could not be measured.
- The static HTML report is generated from the summary and shows no figure the summary does not contain.
- A reader that meets an unsupported event version reports the incompatibility, counts the observation as `unsupported`, and produces no aggregated value from it.

## Scheduler run artifact

**File**: `.hyperflow/scheduler-results.json` — one record per serial or parallel run. Resuming reads it and does not re-execute a task it records as complete.

```ts
interface SchedulerRunResult {
  version: 1;
  finished: boolean;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  groups: Array<{
    id: string;
    taskIds: string[];
    files: string[];
    serialized: boolean;
    conflicts: Array<{ taskId: string; files: string[] }>;
  }>;
  results: Array<{
    taskId: string;
    groupId: string;
    status: "completed" | "failed" | "blocked" | "skipped" | "running";
    repository: string;
    startedAt: string;
    endedAt: string;
    durationMs: number;
    executionOrder: number;
    batch: number;
    filesLocked: string[];
    conflictsWith: string[];
    error: string | null;
    reason: string | null;
    verified: boolean | null;
    approvalId: string | null;
    approvalKind: string | null;
    approvalResources: string[];
    changedFiles: string[];
    blockedBy: string | null;
    preservedCopy: string | null;
  }>;
  artifactPath: string;
  concurrency: number;
  baseRevision: string;
  waits: Array<{ taskId: string; kind: "prerequisite" | "file-lock" | "concurrency"; waitingFor: string[]; reason: string }>;
  warnings: string[];
  mergeOrder: string[];
  dispatched: number;
  halted: boolean;
  remaining: string[];
}
```

Rules:

- Every task the run selected appears exactly once, with its final state and reason.
- A merge conflict leaves the affected task `blocked` and preserves its copy; it is never discarded.
- A task recorded `running` with no outcome is treated as unfinished on resume and re-executed.
- `dispatched` counts attempts, including failures; `remaining` lists the tasks the run did not dispatch.
- A worker is recorded complete only when the verifier accepted it (`verified: true`); an approval stop names the pending request.

## Ablation run artifact

One record per ablation run under `.hyperflow/ablation/`, with the run's log at `.hyperflow/verification/ablation.log`.

```ts
interface AblationRun {
  version: 1;
  id: string;
  behavior: string;                // the behavior the run targets
  source: string;                  // file the mutants were applied to
  mode: "structural" | "string-patch";
  fallbackReason: string | null;   // why the string-patch mode was used
  mutants: Array<{
    id: string;
    description: string;
    caught: boolean;               // a targeted test failed after the mutant
    testRefs: string[];
  }>;
  sensitive: boolean;              // true only when every mutant was caught
  restored: boolean;
  restoredBytesMatch: boolean;     // verified against the original bytes
  ranAt: string;
}
```

Rules:

- `structural` mode uses the TypeScript compiler API and covers TypeScript and JavaScript. Other languages report `string-patch` with the reason; the mode used is never implied.
- The source is restored after the run, including after a failure or interruption, and restoration is verified before any result is reported.
- A single uncaught mutant makes `ablationSensitive` fail and marks weak test sensitivity in the quality report.

## Fuzz run record

**File**: `.hyperflow/verification/fuzz.log` — the run's evidence, written in a replayable form that carries the seed, the generated inputs, and the observed failures.

```ts
interface FuzzRun {
  version: 1;
  id: string;
  mode: "smoke" | "targeted" | "deep";
  seed: string;                    // replaying the seed reproduces the inputs
  casesRequested: number;
  casesExecuted: number;           // equals the inputs actually passed to the target
  failures: Array<{ input: string; observed: string }>;
  targets: string[];               // the code under test
  ranAt: string;
}
```

Rules: smoke is bounded to 100 cases or 60 seconds, targeted to 1000 cases, deep to 10000 cases; deep mode requires an explicit approval. `casesExecuted` is never reported as a number larger than what reached the target.

## Audit and run records

### Workflow run — `.hyperflow/audit.log` (append-only)

```ts
interface WorkflowRun {
  id: string;                      // RUN-*
  command: string;
  phaseBefore: WorkflowPhase;
  phaseAfter: WorkflowPhase;
  startedAt: string;
  finishedAt: string | null;
  status: "running" | "succeeded" | "failed" | "cancelled";
  relatedArtifacts: string[];
}
```

### Audit event — `.hyperflow/audit.log` (append-only)

```ts
interface AuditEvent {
  id: string;                      // AUD-*
  version: 1;                      // event format version; older records read as 1
  runId: string | null;
  event: string;                   // phase.transition, approval.granted, operation.refused, ...
  phase: WorkflowPhase;
  occurredAt: string;
  actor: "user" | "agent" | "tool" | "system";
  details: Record<string, unknown>;
}
```

Every phase transition, every recorded approval, and every refused destructive operation is auditable here. A refusal records the attempted target and the rule that blocked it; a deploy denial is recorded even when every other approval exists.

### Migration record — `.hyperflow/migrations.json`

```ts
interface MigrationRecord {
  id: string;                      // MIG-NNNN
  fromVersion: number;
  toVersion: number;
  name: string;
  appliedAt: string;
  status: "applied" | "failed" | "recovered";
  diagnostics: string[];
}
```

### Diagnostic — reported by doctor and status

```ts
interface Diagnostic {
  id: string;                      // DIAG-*
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
  path: string;
  artifactId: string | null;
  createdAt: string;
}
```

## PRD ingestion artifacts

| File | Content |
|---|---|
| `.hyperflow/prd/source.md` | Verbatim copy of the ingested document |
| `.hyperflow/prd/index.json` | Section map: id, title, level, start/end line, extracted spec and question ids |
| `.hyperflow/prd/extracted-summary.md` | Human-readable summary of what was extracted |

```ts
interface PrdIndex {
  version: 1;
  sourcePath: string;
  ingestedAt: string;
  sections: Array<{
    id: string;
    title: string;
    level: number;
    startLine: number;
    endLine: number;
    extractedSpecs: string[];
    extractedQuestions: string[];
  }>;
}
```

The index is the provenance link: a reader can go from a spec back to the section that produced it. A PRD outside every registered repository is refused unless an explicit allowance is set.

## Release artifacts

| File | Content |
|---|---|
| `.hyperflow/ci/github-actions.yml` | Pipeline for the detected GitHub Actions provider |
| `.hyperflow/ci/gitlab-ci.yml` | Pipeline for the detected GitLab provider |
| `.hyperflow/release.md` | Version, previous version, and the change summary since it |
| `.hyperflow/rollback.md` | Rollback plan for the release |
| Migration checklist | Written with the release artifacts and linked from the notes |
| Observability checklist | Written with the release artifacts and linked from the notes |

Rules:

- CI configuration is derived from the detected stack and the configured gates. A provider that was not detected gets no file, and the absence is stated rather than fabricated.
- No generated pipeline contains a deploy, publish, or release-creation step that runs without approval. Publishing, tagging, and deploying are checklist instructions, not jobs.
- Ship refuses while a required gate is not passing, and refuses a dirty tree without explicit confirmation. The override and the dirty paths are recorded in the audit log.

## Handoff — `.hyperflow/handoff.md`

A compact continuation document, regenerated rather than appended:

```markdown
# HyperFlow Handoff

## Phase
VERIFIED

## Active Plan
PLAN-0002: MVP Implementation (re-planned)

## Decisions
- DEC-0002: Use PostgreSQL as primary database

## Completed Tasks
- TASK-0001: Implement user registration

## Pending Tasks
- TASK-0003: Add password reset

## Blockers
None

## Changed Files
- src/auth/service.ts
- tests/auth.test.ts

## Test Commands
- npm run test:unit

## Known Failures
None

## Next Action
Run /hf-ship to prepare release artifacts.
```

The handoff states the phase, the active plan, the decisions in force, completed and pending tasks, blockers, changed files, test commands, known failures, and the next action. It never replaces `state.json` as an authority.

## Schema versioning and migration

The package writes **schema version 1** for `state.json`, `tasks.json`, `test-map.json`, `quality-gates.json`, and `quality-report.json`. The workspace manifest is a separate file at version 1; the telemetry, fuzz, scheduler, and ablation records carry their own version 1.

| Area | Shipped today |
|---|---|
| Migration registry | One registered v1 migration: it scrubs legacy `project` keys and recovers unreadable state into `BLOCKED`. |
| Workspace | `.hyperflow/workspace.json` at manifest version 1; the root repository is implicit. |
| New directories | The installer creates `architecture/`, `contracts/`, `ci/`, `telemetry/`, `scheduler/`, `ablation/`, plus `release.md`, `rollback.md`, and `handoff.md`. |
| Verification files | `verification/coverage.json`, `verification/security-review.md`, `verification/fuzz.log` at canonical paths. |
| Gates | `threshold`/`maximum` and per-gate duration and evidence are present. |
| Task graph | `repo` binds the spec's registered repository or the primary; `dependencies` are written from the plan's `task_dependencies`; `parallelizable` is derived and stored as a reporting snapshot. |
| Approvals | Ten kinds including `replan`; grants are durable records, with resources in `.hyperflow/approval-scopes.json`. |
| Test map | Includes the optional `browser` command slot. |
| Unmigratable state | Preserved, then recovered to `BLOCKED` with a diagnostic; the migration is forward-only. |

There is no v1 → v2 state migration in the shipped package. Multi-repository data is the separate workspace manifest, not a state field.

## Current shipped state

The package writes schema v1 and the separate v1 workspace manifest. This table states what is true today.

| Area | Shipped today |
|---|---|
| State version | `version: 1`; no `workspace` field. |
| Workspace | `.hyperflow/workspace.json` version 1 with `repositories[]`; the root repository is implicit. |
| Gates | 16 gates plus the optional browser gate, with `threshold`/`maximum`, duration, evidence, and setup-required. |
| Gate evidence | Every evaluated gate carries its elapsed duration and a resolvable evidence path. |
| Task graph | `repo` binds the spec's registered repository or the primary; `dependencies` come from the plan's `task_dependencies`; `parallelizable` is derived; a declared-independent graph carries `dependenciesDeclared`. |
| Approvals | Ten kinds including `replan`; each grant is a durable record; resources live in `.hyperflow/approval-scopes.json`. |
| Decision records | `supersedes` populated on conflict; the earlier decision is marked `superseded`. |
| Plan records | `supersedes` in frontmatter plus a comparison artifact on re-plan. |
| Test map | Unit, integration, BDD, property, fuzz, coverage, lint, typecheck, and the optional browser command. |
| Phases | All 21 reachable; the kernel is the only writer. |
| Artifact homes | `.hyperflow/` includes architecture, contracts, ci, telemetry, scheduler, ablation, release.md, rollback.md, handoff.md. |
| Advanced run records | Structured fuzz/ablation evidence and the scheduler-results record. |
| Migration | v1 only; a migration registry; an unmigratable state becomes BLOCKED with the original preserved. |

## See also

- [Architecture](architecture.md) — where these artifacts are written, and why the kernel is the only writer of the phase.
- [Migration and Rollback Guide](migrations.md) — schema v1, the migration registry, backups, and `BLOCKED` recovery in practice.
- [Command Reference](commands.md) — which command writes which artifact, and the preconditions it checks first.
- [Tools Reference](tools.md) — the tool arguments and result fields that produce these records.
- [Safety and Permission Model](safety.md) — approval kinds, phase-scoped writes, and the deploy denial.
