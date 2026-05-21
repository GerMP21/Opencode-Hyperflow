<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-load-prd

## Purpose

Load a complete PRD document and break it into atomic workflow artifacts.

## Inputs

```text
Path to markdown, text, or supported PRD document.
```

## Preconditions

- PRD file exists at the specified path
- Repository has been initialized with `/hf-init`

## Actions

1. Read the PRD document.
2. Save raw source to `.hyperflow/prd/source.md`.
3. Create `.hyperflow/prd/index.json`.
4. Extract product goals.
5. Extract users and personas.
6. Extract requirements.
7. Extract acceptance criteria.
8. Extract non-goals.
9. Extract constraints.
10. Extract risks.
11. Extract assumptions.
12. Extract explicit decisions.
13. Extract open questions.
14. Write atomic specs to `.hyperflow/specs/`.
15. Write atomic questions to `.hyperflow/questions/`.
16. Write atomic decisions to `.hyperflow/decisions/`.
17. Detect stack.
18. If no stack is identifiable, ask for main stack.
19. Ask dependency clarification questions based on specs and stack.
20. Update state.

## Outputs

```text
.hyperflow/prd/source.md
.hyperflow/prd/index.json
.hyperflow/specs/SPEC-*.md
.hyperflow/questions/Q-*.md
.hyperflow/decisions/DEC-*.md
```

## Safety Boundaries

**Must NOT:**

1. Modify the original PRD file.
2. Skip creating atomic artifacts.
3. Proceed without stack detection.

## Acceptance Criteria

- Given a valid PRD path, HyperFlow creates atomic specs.
- Given ambiguous PRD sections, HyperFlow creates atomic questions.
- Given explicit PRD decisions, HyperFlow creates atomic decisions.
- Given no detectable stack, HyperFlow asks for language, framework, runtime, database, and deployment target.

## References

- Canonical implementation: `src/commands/hf-load-prd.ts`
- Agent: `prd-ingestor`
- Tool: `src/tools/hf_ingest_prd.ts`
