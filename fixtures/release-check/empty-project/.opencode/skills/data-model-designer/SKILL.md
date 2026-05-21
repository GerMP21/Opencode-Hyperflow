<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# data-model-designer

## Purpose

Design data models and schemas.

## Inputs

- Domain requirements
- Integration constraints
- Performance needs

## Outputs

- Entity relationship diagrams
- Schema definitions
- Migration plans

## Preconditions

- Domain is understood
- Database technology is selected

## Safety Boundaries

**Must NOT:**

1. Skip normalization analysis.
2. Ignore query patterns.
3. Miss migration implications.

## References

- Used by: `planning-master`
