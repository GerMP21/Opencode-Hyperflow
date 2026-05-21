<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-init

## Purpose

Initialize HyperFlow in the repository.

## Inputs

```text
Optional flags:
--force
--minimal
```

## Preconditions

- Repository exists and is accessible
- User has write permissions

## Actions

1. Create `.hyperflow/` if missing.
2. Create `.hyperflow/state.json`.
3. Create atomic folders:
   - `.hyperflow/prd/`
   - `.hyperflow/specs/`
   - `.hyperflow/questions/`
   - `.hyperflow/decisions/`
   - `.hyperflow/plans/`
4. Detect stack.
5. If no stack is identifiable, ask for main stack.
6. Detect project conventions if code exists.
7. Create default quality gates.
8. Register plugin files.
9. Run doctor checks.

## Outputs

```text
.hyperflow/state.json
.hyperflow/quality-gates.json
.hyperflow/handoff.md
.hyperflow/specs/
.hyperflow/questions/
.hyperflow/decisions/
.hyperflow/plans/
```

## Safety Boundaries

**Must NOT:**

1. Overwrite existing HyperFlow artifacts without approval (unless --force).
2. Skip stack detection.
3. Leave initialization incomplete.

## Acceptance Criteria

- Running `/hf-init` in a repository creates all required state files and folders.
- Running `/hf-init` twice is idempotent.
- The command does not overwrite existing HyperFlow artifacts without approval.
- If no stack is detectable, the command asks the user for stack direction.

## References

- Canonical implementation: `src/commands/hf-init.ts`
- Agent: `hyper-conductor`
