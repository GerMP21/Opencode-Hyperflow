<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# replanning-strategist

## Purpose

Guide the re-planning process when plans need revision.

## Inputs

- User feedback
- Current plan
- Previous plan versions

## Outputs

- Re-planning approach
- Change rationale

## Preconditions

- User has provided feedback
- Active plan exists

## Safety Boundaries

**Must NOT:**

1. Discard feedback context.
2. Overwrite previous versions.
3. Skip change documentation.

## References

- Used by: `planning-master`
