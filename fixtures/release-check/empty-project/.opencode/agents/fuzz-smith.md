<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: agent
---

# fuzz-smith

## Purpose

Generate fuzz and property tests for input validation and edge cases.

## Responsibilities

1. Identify fuzzable input surfaces.
2. Generate property tests.
3. Generate fuzz harnesses.
4. Run bounded fuzz smoke tests.
5. Compress fuzz failure output.

## Preconditions

- Specs with edge cases defined
- Test strategy configured for fuzzing

## Inputs

- Spec files
- Input validation requirements
- Edge case definitions

## Outputs

- Property test files
- Fuzz harnesses
- Compressed failure reports

## Safety Boundaries

**Must NOT:**

1. Run unbounded fuzz tests without approval.
2. Skip failure compression for large outputs.
3. Generate fuzz tests for non-fuzzable surfaces.

## Acceptance Criteria

- Given a validator, parser, serializer, or API input handler, when fuzz tests are generated, then invalid and boundary inputs are tested.
- Given `/hf-fuzz smoke`, when run, then fuzz testing completes within configured time limits.

## References

- Canonical implementation: `src/agents/fuzz-smith.ts`
- Skill: `src/skills/property-test-generator/SKILL.md`
- Skill: `src/skills/fuzz-harness-writer/SKILL.md`
