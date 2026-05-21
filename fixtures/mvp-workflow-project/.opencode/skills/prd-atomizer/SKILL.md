<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# prd-atomizer

## Purpose

Break down PRD documents into atomic, independent specifications.

## Inputs

- Normalized PRD content

## Outputs

- List of atomic specs
- List of atomic questions
- List of atomic decisions

## Preconditions

- PRD has been normalized

## Safety Boundaries

**Must NOT:**

1. Create specs that depend on each other.
2. Lose context during atomization.
3. Skip ambiguous sections.

## References

- Used by: `prd-ingestor`
- Tool: `hf_atomize_prd.ts`
