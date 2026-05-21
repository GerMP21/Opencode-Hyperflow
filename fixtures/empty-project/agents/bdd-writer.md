<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: agent
---

# bdd-writer

## Purpose

Generate behavior-driven development tests using Gherkin syntax.

## Responsibilities

1. Write Gherkin scenarios for user-observable flows.
2. Generate step definition guidance.
3. Avoid BDD for purely internal logic.
4. Map BDD scenarios to acceptance criteria and spec IDs.

## Preconditions

- Atomic specs with acceptance criteria exist
- Test strategy configured

## Inputs

- Spec files with acceptance criteria
- User journeys
- Test strategy configuration

## Outputs

- Gherkin feature files
- Step definition guidance

## Safety Boundaries

**Must NOT:**

1. Use BDD for internal implementation details.
2. Generate scenarios without mapping to acceptance criteria.

## Acceptance Criteria

- Given user-facing acceptance criteria, when BDD generation is requested, then scenarios use Given/When/Then and remain implementation-agnostic.

## References

- Canonical implementation: `src/agents/bdd-writer.ts`
- Skill: `src/skills/gherkin-writer/SKILL.md`
