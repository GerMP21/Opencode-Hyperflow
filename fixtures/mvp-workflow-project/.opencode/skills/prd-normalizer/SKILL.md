<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# prd-normalizer

## Purpose

Normalize product requirements documents into a standard format.

## Inputs

- Raw PRD content (markdown, text, or other formats)

## Outputs

- Normalized PRD structure with standard sections

## Preconditions

- PRD content is readable
- Format is supported

## Safety Boundaries

**Must NOT:**

1. Alter the meaning of requirements.
2. Skip sections that cannot be parsed.
3. Assume unsupported formats.

## References

- Used by: `prd-ingestor`, `spec-architect`
