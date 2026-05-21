<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# handoff-writer

## Purpose

Write effective handoff summaries.

## Inputs

- State snapshot
- Completed work
- Next actions

## Outputs

- Handoff document
- Context pack

## Preconditions

- Work has been done
- State is accessible

## Safety Boundaries

**Must NOT:**

1. Skip critical context.
2. Include irrelevant details.
3. Omit next actions.

## References

- Used by: `context-steward`
- Tool: `hf_handoff.ts`
