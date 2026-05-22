# Safety and Permission Model

HyperFlow operates with a safety-first philosophy. This document explains the permission model, approval gates, and conflict resolution policies.

## Core Safety Principles

1. **No Silent Overwrites**: HyperFlow never overwrites user files without explicit consent
2. **Backup Before Change**: All destructive operations create backups first
3. **Dry Run Support**: Dangerous operations support `--dry-run` for preview
4. **Immutable Artifacts**: Plans and decisions are append-only
5. **Explicit Approval**: Destructive actions require explicit approval
6. **Audit Trail**: Every mutation is logged for accountability

## Permission Model

### Approval Kinds

| Kind | Description | Triggers |
|------|-------------|----------|
| `specs` | Specification approval | Before planning with specs |
| `plan` | Plan activation | Before activating new plan |
| `dependency` | Dependency installation | Before installing packages |
| `migration` | Schema migration | Major version migrations |
| `security-critical-code` | Security changes | Auth, crypto, payment code |
| `delete-files` | File deletion | Deleting existing files |
| `commit` | Git commit | Automated commits |
| `deploy` | Production deploy | Release deployment |
| `refactor-behavior-change` | Behavior change | Refactor with behavior change |

### Approval Record Structure

```typescript
interface ApprovalRecord {
  id: string;
  kind: ApprovalKind;
  status: "pending" | "approved" | "rejected";
  requestedAt: string;
  resolvedAt: string | null;
  reason: string | null;
  relatedArtifacts: string[];
}
```

## Conflict Resolution Policy

### File Conflict Detection

When installing or updating files, HyperFlow checks for conflicts:

```
IF file doesn't exist:
  → Write file
ELSE IF file is identical to template:
  → No-op (no write needed)
ELSE IF file has user modifications:
  → CONFLICT DETECTED
  → Refuse overwrite (default)
  → Require --force flag
```

### Conflict Resolution Options

| Scenario | Behavior |
|----------|----------|
| No conflict | Write file normally |
| Identical content | Skip (idempotent) |
| User-modified file | Refuse, report conflict |
| With `--dry-run` | Preview, no writes |
| With `--force` | Backup, then overwrite |

### Backup Strategy

When `--force` is used:

1. Create backup directory: `.hyperflow/backups/YYYY-MM-DD-HH-MM-SS/`
2. Copy original file to backup
3. Write new content
4. Log backup location

## Command-Specific Safety

### Install Command (`npx opencode-hyperflow install`)

**Conflict Behavior**:
```bash
# Default: refuse conflicts with user-modified files
npx opencode-hyperflow install
# Warning: Conflicts detected — run with --force to overwrite

# Preview changes without writing
npx opencode-hyperflow install --dry-run

# Force overwrite (creates backups of conflicting files first)
npx opencode-hyperflow install --force

# Check installation health
npx opencode-hyperflow doctor
```

**Protected Files**:
- `.opencode/**` managed assets — tracked via `hyperflow-managed version=1` markers
- `.hyperflow/state.json` canonical state — never overwritten by installer
- User files modified after install — refused unless `--force`

### Reset Command (`/hf-reset`)

**Modes and Safety** (run inside OpenCode):

| Mode | Approval Required | Scope |
|------|-------------------|-------|
| `soft` | No | Back up and clear transient logs |
| `task` | No | Reset only the current task state |
| `full` | Yes (explicit user approval) | Back up state and clear everything |

```
# Inside OpenCode:
/hf-reset             # prompted for mode
/hf-reset soft        # safe: clears logs
/hf-reset task        # clears current task
/hf-reset full        # requires confirmation — backs up state first
```

### Plan Commands (`hf-plan`, `hf-replan`)

**Immutable Plans**:
- Once activated, plans cannot be modified
- Replanning creates new version (PLAN-0002, etc.)
- Old plans preserved for history

### Implement Command (`hf-implement`)

**TDD Enforcement**:
1. Non-scaffolding tasks require failing test first
2. Implementation only proceeds after test failure confirmed
3. Tests must pass before task complete

**Repair Cap**:
- Maximum 3 repair attempts per task
- After 3 failures, task marked as blocked
- Requires manual intervention or replanning

### Ship Command (`/hf-ship`)

**Deployment Gate** (run inside OpenCode):

```
/hf-ship             # Generate CI/CD and release artifacts only — no deploy
```

HyperFlow never deploys to production automatically. `/hf-ship` generates CI config, release notes, and rollback checklists as files. Actual deployment is left to the user.

### Bugfix Command (`hf-bugfix`)

**Regression-First Safety**:
1. Bug spec created (SPEC-BUG-NNNN)
2. Reproduction test required before fix
3. Fix only applied after regression test exists
4. Regression must fail before fix, pass after

### Refactor Command (`hf-refactor`)

**Behavior Preservation**:
1. Refactor spec created (SPEC-REFACTOR-NNNN)
2. Characterization tests checked
3. If coverage insufficient, characterization required first
4. Behavior changes require `--behavior-change` flag and approval

## Quality Gates

### Required vs Optional Gates

| Gate | Required | Block Ship |
|------|----------|------------|
| Lint | Yes | Yes |
| Type check | Yes | Yes |
| Unit tests | Yes | Yes |
| Integration tests | No | No |
| Coverage | No | No |
| BDD | No | No |
| Security review | Yes (critical paths) | Yes |
| Fuzz | No | No |

### Gate Status Values

- `pending`: Not yet run
- `passed`: Gate passed
- `failed`: Gate failed (blocks if required)
- `skipped`: Intentionally skipped
- `setup-required`: Dependencies missing

## Blocker Resolution

### Automatic Blockers

These conditions block workflow progression:

| Blocker | Resolution |
|---------|------------|
| Unresolved questions | `hf-clarify` to answer |
| Unconfirmed specs | Review and confirm specs |
| Failed quality gates | Fix issues, `hf-verify` |
| Missing approvals | Review and approve |
| Repair cap reached | Manual fix or replan |

### Question Blocking

Questions with `blocks` field block specified artifacts:

```yaml
---
id: Q-0001
title: Which database?
status: unresolved
blocks: [PLAN-0001, SPEC-0002]  # Blocks these artifacts
---
```

Until Q-0001 is resolved:
- `hf-plan` is blocked
- SPEC-0002 cannot be confirmed

## Audit Trail

Every workflow operation is logged:

### Audit Log Location

`.hyperflow/audit.log`

### Event Types

| Event | Description |
|-------|-------------|
| `command:start` | Command execution started |
| `command:end` | Command execution completed |
| `phase:change` | Workflow phase changed |
| `artifact:create` | New artifact created |
| `artifact:update` | Artifact modified |
| `approval:requested` | Approval requested |
| `approval:resolved` | Approval granted/rejected |
| `backup:create` | Backup created |
| `error` | Error occurred |

### Audit Event Structure

```json
{
  "id": "AUD-abc123",
  "runId": "RUN-def456",
  "event": "artifact:create",
  "phase": "PLAN_CONFIRMED",
  "occurredAt": "2024-01-15T10:30:00Z",
  "actor": "user",
  "details": {
    "artifactId": "SPEC-0001",
    "path": ".hyperflow/specs/SPEC-0001.md"
  }
}
```

## Error Handling

### Structured Errors

All errors include:
- Error code (machine-readable)
- Human-readable message
- Path to problematic file (if applicable)
- Suggested next action

### Error Categories

| Code | Description | Action |
|------|-------------|--------|
| `E_PHASE` | Illegal phase transition | Check `hf-status` |
| `E_BLOCK` | Blocked by dependencies | Resolve blockers |
| `E_APPROVE` | Approval required | Review and approve |
| `E_CONFLICT` | File conflict detected | Use `--force` or resolve |
| `E_VALIDATION` | Schema validation failed | Fix malformed data |
| `E_LOCK` | Resource locked | Wait or clear locks |

## Security Considerations

### Path Traversal Prevention

PRD ingestion and file operations reject path traversal:

```bash
# Blocked: path traversal attempt
opencode-hyperflow load-prd ../../../etc/passwd
# Error: Path outside project root
```

### Shell Injection Prevention

User input is never passed directly to shell:

```typescript
// Safe: use execFile with array args
execFile("git", ["add", filePath]);

// Unsafe: string interpolation
exec(`git add ${userInput}`);
```

### Secret Detection

HyperFlow avoids storing secrets in:
- State files
- Artifacts
- Audit logs
- Error messages

## Best Practices

### For Users

1. **Always use `--dry-run`** before `--force`
2. **Review conflicts** before overwriting
3. **Commit before major operations** (`hf-reset full`)
4. **Answer questions promptly** to avoid blocking
5. **Review plans** before activation

### For Developers

1. **Always validate inputs** with schemas
2. **Create backups** before destructive operations
3. **Log audit events** for state changes
4. **Check permissions** before mutations
5. **Use atomic writes** for file operations

## Emergency Procedures

### Recovery from Corrupt State

```bash
# Check installation health and state validity
npx opencode-hyperflow doctor

# Restore state.json from the partial-install recovery record (if present)
# Recovery records are at .hyperflow/install-recovery.json
# Running install again auto-rolls back any interrupted install:
npx opencode-hyperflow install

# Manual state restore: .hyperflow/state.json can be edited directly,
# as long as the JSON matches the State schema (see docs/schemas.md).

# Last resort: full reset (run inside OpenCode)
/hf-reset full
# Then re-initialize
/hf-init
```

### Clearing Locks

If a lock file is stale:

```bash
# The lock file is .hyperflow/.state.lock (if it exists)
# Remove manually if the process that created it is no longer running:
rm .hyperflow/.state.lock

# Verify state
npx opencode-hyperflow doctor
```

## Compliance

HyperFlow's safety model supports:

- **Audit requirements**: Complete audit trail
- **Change management**: Approval gates and backups
- **Quality gates**: Required checks before release
- **Traceability**: Deterministic IDs link specs to code
- **Reversibility**: Backups enable rollback
