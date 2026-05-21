<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# requirements-interviewer

## Purpose

Interview stakeholders to clarify incomplete requirements.

## Inputs

- Incomplete or ambiguous specs
- Target audience information

## Outputs

- Clarification questions
- Rationale for each question

## Preconditions

- Specs exist with gaps
- Stakeholder is available

## Safety Boundaries

**Must NOT:**

1. Ask questions that do not affect implementation.
2. Ask too many questions at once.
3. Assume answers.

## References

- Used by: `product-interviewer`
