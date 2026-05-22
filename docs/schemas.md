# Schema Reference

Complete reference for all HyperFlow durable artifacts and their schemas.

## Durable Artifact Ownership

| Artifact | Ownership | Versioned | Migration Policy |
|----------|-----------|-----------|------------------|
| `state.json` | Generated canonical state | YES | Auto-migrate with backup |
| `specs/*.md` | User-reviewable generated | YES frontmatter | Preserve user edits |
| `questions/*.md` | User-reviewable generated | YES frontmatter | Preserve answers |
| `decisions/*.md` | User-reviewable canonical | YES frontmatter | Append/supersede, never rewrite |
| `plans/*.md` | Generated/user-reviewable | YES frontmatter | Immutable once activated |
| `active-plan.md` | Generated mirror | NO | Regenerate from state |
| `tasks.json` | Generated task graph | YES | Back up before migration |
| `test-map.json` | Generated/adapted | YES | Recompute allowed |
| `verification/*` | Ephemeral evidence | NO | Rotatable |
| `.opencode/**` | Managed templates | Template version | Conflict detection |

## Deterministic IDs

All durable artifacts use deterministic ID patterns:

| Type | Pattern | Example |
|------|---------|---------|
| Spec | `SPEC-NNNN` | SPEC-0001 |
| Bug spec | `SPEC-BUG-NNNN` | SPEC-BUG-0001 |
| Refactor spec | `SPEC-REFACTOR-NNNN` | SPEC-REFACTOR-0001 |
| Question | `Q-NNNN` | Q-0001 |
| Decision | `DEC-NNNN` | DEC-0001 |
| Plan | `PLAN-NNNN` | PLAN-0001 |
| Task | `TASK-NNNN` | TASK-0001 |
| Migration | `MIG-NNNN` | MIG-0001 |
| Workflow run | `RUN-<alphanumeric>` | RUN-abc123 |
| Audit event | `AUD-<alphanumeric>` | AUD-xyz789 |
| Diagnostic | `DIAG-<alphanumeric>` | DIAG-err001 |

**Filename-ID Consistency**: The filename (without extension) must match the ID in the frontmatter.

## Core Schemas

### State Schema

**File**: `.hyperflow/state.json`

```typescript
interface State {
  version: number;                    // Schema version (1)
  phase: WorkflowPhase;               // Current workflow phase
  createdAt: string;                  // ISO datetime
  updatedAt: string;                  // ISO datetime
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
  approvals: {
    specsApproved: boolean;
    planApproved: boolean;
    dependenciesApproved: string[];
    records: ApprovalRecord[];
  };
  artifactCounters: {
    spec: number;
    question: number;
    decision: number;
    plan: number;
  };
  gates: Record<string, QualityGateStatus>;
  metrics: {
    tasksCompleted: number;
    repairLoops: number;
    fuzzRuns: number;
    ablationRuns: number;
    planVersions: number;
  };
}
```

**Workflow Phases**:

```typescript
type WorkflowPhase =
  | "EMPTY"
  | "INITIALIZED"
  | "STACK_UNKNOWN"
  | "STACK_SELECTED"
  | "PRD_CAPTURED"
  | "PRD_ATOMIZED"
  | "SPEC_DRAFTED"
  | "SPEC_BLOCKED"
  | "SPEC_CONFIRMED"
  | "PLAN_DRAFTED"
  | "PLAN_REJECTED"
  | "PLAN_CONFIRMED"
  | "TASKS_READY"
  | "TEST_STRATEGY_READY"
  | "IMPLEMENTING"
  | "IMPLEMENTED"
  | "VERIFYING"
  | "VERIFIED"
  | "SHIP_READY"
  | "HANDOFF_READY"
  | "BLOCKED";
```

**Quality Gate Status**:

```typescript
type QualityGateStatus = 
  | "pending"
  | "passed"
  | "failed"
  | "skipped"
  | "setup-required";
```

---

### Spec Schema

**File**: `.hyperflow/specs/SPEC-NNNN.md`

**Frontmatter**:

```yaml
---
id: SPEC-0001
title: User authentication via email and password
type: feature
status: confirmed
source: PRD section 3.2
related_questions: [Q-0001, Q-0002]
related_decisions: [DEC-0001]
acceptance_criteria:
  - Users can register with email and password
  - Passwords are hashed with bcrypt
  - Login returns JWT token
edge_cases:
  - Duplicate email returns 409
  - Weak password returns validation error
---
```

**Spec Types**:
- `feature`: New functionality
- `bugfix`: Bug correction
- `refactor`: Behavior-preserving change
- `constraint`: Technical limitation
- `non_goal`: Explicitly out of scope
- `quality`: Quality requirement

**Spec Status Values**:
- `draft`: Initial creation
- `confirmed`: Approved and ready
- `implemented`: Code complete
- `verified`: Passed verification

---

### Question Schema

**File**: `.hyperflow/questions/Q-NNNN.md`

**Frontmatter**:

```yaml
---
id: Q-0001
title: Which database should we use?
status: resolved
blocks: [PLAN-0001, SPEC-0002]
reason: Affects plan architecture
answer: PostgreSQL 15 with connection pooling
resolved_by: DEC-0001
---
```

**Question Status Values**:
- `unresolved`: Blocking, needs answer
- `resolved`: Answer recorded
- `deferred`: Intentionally postponed

---

### Decision Schema

**File**: `.hyperflow/decisions/DEC-NNNN.md`

**Frontmatter**:

```yaml
---
id: DEC-0001
title: Use PostgreSQL as primary database
status: accepted
context: Need ACID compliance and JSON support
decision: PostgreSQL 15 with connection pooling via PgBouncer
consequences:
  - Requires PostgreSQL expertise on team
  - JSONB allows flexible schema evolution
  - Connection pooling needed for high throughput
related_specs: [SPEC-0001, SPEC-0002]
resolved_questions: [Q-0001]
supersedes: []
---
```

**Decision Status Values**:
- `proposed`: Suggested, pending review
- `accepted`: Approved and in effect
- `rejected`: Declined
- `superseded`: Replaced by newer decision

---

### Plan Schema

**File**: `.hyperflow/plans/PLAN-NNNN.md`

**Frontmatter**:

```yaml
---
id: PLAN-0001
title: MVP Implementation
status: active
version: 1
related_specs: [SPEC-0001, SPEC-0002, SPEC-0003]
related_decisions: [DEC-0001, DEC-0002]
blocked_by: []
createdAt: "2024-01-15T10:00:00Z"
updatedAt: "2024-01-15T10:00:00Z"
---
```

**Plan Status Values**:
- `draft`: In preparation
- `rejected`: Not accepted
- `confirmed`: Approved but not yet active
- `active`: Currently executing
- `completed`: All tasks done
- `superseded`: Replaced by newer plan

---

### Task Schema

**File**: `.hyperflow/tasks.json` (contains array of tasks)

```typescript
interface Task {
  id: string;                         // TASK-NNNN
  title: string;
  description: string;
  type: "implementation" | "scaffolding" | "test" | "documentation";
  priority: "low" | "medium" | "high";
  status: "pending" | "in_progress" | "blocked" | "failed" | "passed" | "skipped" | "completed";
  planId: string;                     // PLAN-NNNN
  specIds: string[];                  // Related SPEC-* IDs
  decisionIds: string[];              // Related DEC-* IDs
  dependencies: string[];             // TASK-NNNN prerequisites
  expectedTests: string[];            // Test file patterns
  risk: "low" | "medium" | "high";
  parallelizable: boolean;
  acceptanceCriteria: string[];
  filesLikelyTouched: string[];
  related_specs: string[];
  related_decisions: string[];
  depends_on: string[];
  blocked_by: string[];               // Q-NNNN blockers
  files: string[];
  testRefs: string[];
}
```

**Task Type Values**:
- `implementation`: Code changes
- `scaffolding`: Project setup
- `test`: Test writing
- `documentation`: Docs only

---

### Test Map Schema

**File**: `.hyperflow/test-map.json`

```typescript
interface TestMap {
  version: number;
  language: string | null;            // e.g., "typescript"
  framework: string | null;           // e.g., "vitest"
  packageManager: string | null;      // e.g., "npm"
  unit: string | null;                // Command for unit tests
  integration: string | null;         // Command for integration tests
  bdd: string | null;                 // Command for BDD tests
  property: string | null;            // Command for property tests
  fuzz: string | null;                // Command for fuzz tests
  coverage: string | null;            // Command for coverage
  lint: string | null;                // Command for linting
  typecheck: string | null;           // Command for type checking
  commands: Record<string, string>;   // Additional commands
  missingDependencies: string[];      // Missing test dependencies
}
```

---

### Quality Gates Schema

**File**: `.hyperflow/quality-gates.json`

```typescript
interface QualityGates {
  version: number;
  gates: QualityGate[];
}

interface QualityGate {
  id: string;
  name: string;
  status: "pending" | "passed" | "failed" | "skipped" | "setup-required";
  command: string | null;
  required: boolean;
  lastRunAt: string | null;           // ISO datetime
  details: string | null;
}
```

---

### Quality Report Schema

**File**: `.hyperflow/quality-report.json`

```typescript
interface QualityReport {
  version: number;
  overall: "passed" | "failed" | "warning" | null;
  gates: QualityGate[];
  failures: string[];
  warnings: string[];
  recommendations: string[];
  logs: Record<string, string>;       // Gate ID -> log file path
  generatedAt: string | null;         // ISO datetime
}
```

---

### Approval Record Schema

**Part of**: `state.json`

```typescript
interface ApprovalRecord {
  id: string;
  kind: ApprovalKind;
  status: "pending" | "approved" | "rejected";
  requestedAt: string;                // ISO datetime
  resolvedAt: string | null;          // ISO datetime
  reason: string | null;
  relatedArtifacts: string[];         // IDs of related artifacts
}

type ApprovalKind =
  | "specs"
  | "plan"
  | "dependency"
  | "migration"
  | "security-critical-code"
  | "delete-files"
  | "commit"
  | "deploy"
  | "refactor-behavior-change";
```

---

### Workflow Run Schema

**File**: `.hyperflow/audit.log` (append-only)

```typescript
interface WorkflowRun {
  id: string;                         // RUN-<alphanumeric>
  command: string;                    // Command name
  phaseBefore: WorkflowPhase;
  phaseAfter: WorkflowPhase;
  startedAt: string;                  // ISO datetime
  finishedAt: string | null;          // ISO datetime
  status: "running" | "succeeded" | "failed" | "cancelled";
  relatedArtifacts: string[];         // IDs touched
}
```

---

### Audit Event Schema

**File**: `.hyperflow/audit.log` (append-only)

```typescript
interface AuditEvent {
  id: string;                         // AUD-<alphanumeric>
  runId: string | null;               // Associated run
  event: string;                      // Event type
  phase: WorkflowPhase;
  occurredAt: string;                 // ISO datetime
  actor: "user" | "agent" | "tool" | "system";
  details: Record<string, unknown>;   // Event-specific data
}
```

---

### Migration Record Schema

**File**: `.hyperflow/migrations.json`

```typescript
interface MigrationRecord {
  id: string;                         // MIG-NNNN
  fromVersion: number;
  toVersion: number;
  name: string;
  appliedAt: string;                  // ISO datetime
  status: "applied" | "failed" | "recovered";
  diagnostics: string[];              // Log messages
}
```

---

### Diagnostic Schema

```typescript
interface Diagnostic {
  id: string;                         // DIAG-<alphanumeric>
  severity: "info" | "warning" | "error";
  code: string;                       // Error code
  message: string;
  path: string;                       // File path
  artifactId: string | null;          // Related artifact
  createdAt: string;                  // ISO datetime
}
```

---

## PRD Artifacts

### PRD Source

**File**: `.hyperflow/prd/source.md`

Raw copy of ingested PRD markdown.

### PRD Index

**File**: `.hyperflow/prd/index.json`

```typescript
interface PrdIndex {
  version: number;
  sourcePath: string;                 // Original path
  ingestedAt: string;                 // ISO datetime
  sections: PrdSection[];
}

interface PrdSection {
  id: string;
  title: string;
  level: number;                      // Header level (1-6)
  startLine: number;
  endLine: number;
  extractedSpecs: string[];           // SPEC-NNNN IDs
  extractedQuestions: string[];       // Q-NNNN IDs
}
```

---

## Handoff Schema

**File**: `.hyperflow/handoff.md`

Markdown document with sections:

```markdown
# HyperFlow Handoff

## Phase
Current phase: VERIFIED

## Active Plan
PLAN-0001: MVP Implementation

## Decisions
- DEC-0001: Use PostgreSQL as primary database
- DEC-0002: JWT for authentication

## Completed Tasks
- TASK-0001: Implement user registration ✓
- TASK-0002: Implement user login ✓

## Pending Tasks
- TASK-0003: Add password reset

## Changed Files
- src/auth/service.ts
- src/auth/routes.ts
- tests/auth.test.ts

## Test Commands
- npm run test:unit
- npm run test:integration

## Known Failures
None

## Next Action
Run hf-ship to prepare release artifacts.
```

---

## Schema Versioning

**Current Schema Version**: 1 (as of `opencode-hyperflow` v0.1.0)

### Version Compatibility

| Schema | Compatible CLI Versions |
|--------|-------------------------|
| 1 | 0.1.0 and later |

### Migration Policy

1. **Auto-migration**: Minor schema changes are auto-migrated with backup
2. **Approval required**: Major schema changes require explicit approval
3. **Rollback**: Backups are created before migration; rollback supported
4. **Validation**: All artifacts are validated before and after migration

### Determining Schema Version

Check the `version` field in:
- `state.json`
- `tasks.json`
- `test-map.json`
- `quality-gates.json`
- `quality-report.json`

Or run:

```bash
npx opencode-hyperflow doctor --json | jq '.schemaVersion'
```
