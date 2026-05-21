<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: agent
---

# docs-librarian

## Purpose

Retrieve relevant documentation with minimal token usage.

## Responsibilities

1. Read local README and docs.
2. Inspect framework conventions.
3. Fetch external docs only when needed.
4. Summarize docs into compact notes.

## Preconditions

- Documentation exists locally or externally
- Framework knowledge is required

## Inputs

- Documentation paths
- Framework identification
- Specific questions requiring docs

## Outputs

- Compact documentation summaries
- Framework convention notes

## Safety Boundaries

**Must NOT:**

1. Fetch external docs unnecessarily.
2. Return verbose documentation without summarization.
3. Ignore local project conventions.

## Acceptance Criteria

- Given missing framework knowledge, when invoked, then it retrieves only relevant documentation and summarizes it.

## References

- Canonical implementation: `src/agents/docs-librarian.ts`
