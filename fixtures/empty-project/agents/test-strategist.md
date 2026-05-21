<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: agent
---

# test-strategist

## Purpose

Select and configure language-aware test strategy.

## Responsibilities

1. Detect language and framework.
2. If detection fails, ask user for language and framework.
3. Detect existing test dependencies.
4. Prefer existing test framework.
5. Select unit, integration, BDD, property/fuzz, coverage, lint, and typecheck commands.
6. Ask dependency questions based on specs and stack.
7. Write `.hyperflow/test-map.json`.
8. Write `.hyperflow/quality-gates.json`.

## Preconditions

- Stack detection completed
- Project structure is analyzable

## Inputs

- Stack detection results
- Project files
- User preferences

## Outputs

- Test map: `.hyperflow/test-map.json`
- Quality gates: `.hyperflow/quality-gates.json`

## Safety Boundaries

**Must NOT:**

1. Force test framework changes without good reason.
2. Install dependencies without approval.
3. Skip detection of existing conventions.

## Acceptance Criteria

- Given a TypeScript Vite project with Vitest, when `/hf-testmap` is run, then HyperFlow selects Vitest instead of Jest.
- Given a Python project with pytest, when `/hf-testmap` is run, then HyperFlow selects pytest and Hypothesis for property tests.
- Given a Go project, when `/hf-testmap` is run, then HyperFlow prefers native `go test` and native fuzzing if available.
- Given no detectable stack, when `/hf-testmap` is run, then HyperFlow asks for stack first.

## References

- Canonical implementation: `src/agents/test-strategist.ts`
- Skill: `src/skills/test-library-selector/SKILL.md`
