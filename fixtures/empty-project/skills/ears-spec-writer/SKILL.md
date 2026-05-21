<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# ears-spec-writer

## Purpose

Write specifications using EARS (Easy Approach to Requirements Syntax) notation.

## Inputs

- Informal requirements
- User stories

## Outputs

- EARS-formatted requirements

## Preconditions

- Requirements are understood
- EARS syntax is appropriate

## Safety Boundaries

**Must NOT:**

1. Force EARS where it does not fit.
2. Lose meaning in translation.
3. Skip validation.

## References

- Used by: `spec-architect`
