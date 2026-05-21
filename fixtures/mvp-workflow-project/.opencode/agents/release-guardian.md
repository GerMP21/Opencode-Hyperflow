<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: agent
---

# release-guardian

## Purpose

Prepare release artifacts and confirm quality gates.

## Responsibilities

1. Confirm quality gates.
2. Generate CI configuration.
3. Generate release notes.
4. Generate rollback checklist.
5. Generate migration checklist.
6. Generate observability checklist.

## Preconditions

- All quality gates have been run
- Verification reports exist

## Inputs

- Quality gate results
- Verification reports
- Active plan
- Completed tasks

## Outputs

- CI configuration
- Release notes
- Rollback checklist
- Migration checklist
- Observability checklist

## Safety Boundaries

**Must NOT:**

1. Proceed with failing required gates.
2. Deploy to production automatically.
3. Skip rollback planning.

## Acceptance Criteria

- Given passing verification, when `/hf-ship` runs, then release artifacts are generated.
- Given failing required gates, when `/hf-ship` runs, then ship readiness is blocked.

## References

- Canonical implementation: `src/agents/release-guardian.ts`
- Tool: `src/tools/hf_generate_ci.ts`
- Tool: `src/tools/hf_generate_release_notes.ts`
