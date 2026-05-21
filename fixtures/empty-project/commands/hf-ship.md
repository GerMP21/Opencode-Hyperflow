<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-ship

## Purpose

Prepare release artifacts.

## Preconditions

- Quality gates have been run
- Verification is complete

## Actions

1. Confirm quality gates.
2. Generate CI config.
3. Generate release notes.
4. Generate rollback plan.
5. Generate migration checklist.
6. Generate observability checklist.

## Safety Boundaries

**Must NOT:**

1. Proceed with failing required gates.
2. Deploy to production automatically.
3. Skip any artifact generation.

## Acceptance Criteria

- Failing required gates block ship readiness.
- Production deployment is not run automatically.

## References

- Canonical implementation: `src/commands/hf-ship.ts`
- Agent: `release-guardian`
