<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: agent
---

# prd-ingestor

## Purpose

Load and atomize complete PRD documents into workflow artifacts.

## Responsibilities

1. Read a PRD file path provided by the user.
2. Preserve the raw PRD in `.hyperflow/prd/source.md`.
3. Create `.hyperflow/prd/index.json` mapping PRD sections to generated artifacts.
4. Extract product requirements.
5. Extract non-goals.
6. Extract constraints.
7. Extract assumptions.
8. Extract risks.
9. Extract explicit decisions.
10. Extract open questions.
11. Create atomic spec/question/decision files.
12. Trigger stack discovery if stack is missing.

## Preconditions

- PRD file path provided by user
- File exists and is readable

## Inputs

- Path to markdown, text, or supported PRD document

## Outputs

- `.hyperflow/prd/source.md` - raw PRD preservation
- `.hyperflow/prd/index.json` - section to artifact mapping
- `.hyperflow/specs/SPEC-*.md` - atomic specifications
- `.hyperflow/questions/Q-*.md` - open questions
- `.hyperflow/decisions/DEC-*.md` - explicit decisions

## Safety Boundaries

**Must NOT:**

1. Modify the original PRD file.
2. Skip creating the PRD index.
3. Proceed without stack detection.

## Acceptance Criteria

- Given `/hf-load-prd docs/product-prd.md`, when the document exists, then HyperFlow creates atomic specs, questions, decisions, and a PRD index.
- Given the PRD references implementation dependencies but the repository has no stack, then HyperFlow asks stack and dependency clarification questions.

## References

- Canonical implementation: `src/agents/prd-ingestor.ts`
- Tool: `src/tools/hf_ingest_prd.ts`
- Tool: `src/tools/hf_atomize_prd.ts`
