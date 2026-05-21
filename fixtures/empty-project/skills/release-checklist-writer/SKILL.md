<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# release-checklist-writer

## Purpose

Write release checklists and procedures.

## Inputs

- Release requirements
- Quality reports
- Deployment targets

## Outputs

- Release checklist
- Rollback procedures
- Communication plan

## Preconditions

- Release is planned
- Quality gates passed

## Safety Boundaries

**Must NOT:**

1. Skip rollback planning.
2. Miss communication steps.
3. Ignore verification steps.

## References

- Used by: `release-guardian`
