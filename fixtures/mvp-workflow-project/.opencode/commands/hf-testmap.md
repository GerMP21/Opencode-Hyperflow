<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: command
---

# /hf-testmap

## Purpose

Select language-aware test stack.

## Preconditions

- Stack detection completed
- Project is analyzable

## Actions

1. Detect project language and framework.
2. If stack cannot be detected, ask user for main stack.
3. Detect existing test dependencies.
4. Select unit, integration, BDD, property/fuzz, coverage, lint, and typecheck tools.
5. Ask dependency questions based on specs.
6. Generate commands.
7. Identify missing dependencies.
8. Ask before installation.

## Outputs

```text
.hyperflow/test-map.json
.hyperflow/quality-gates.json
.hyperflow/questions/Q-*.md if dependency choices are unresolved
```

## Safety Boundaries

**Must NOT:**

1. Force test framework changes.
2. Install dependencies without approval.
3. Skip detection of existing conventions.

## Acceptance Criteria

- Existing test conventions are preferred.
- Missing dependencies are listed but not installed without approval.
- Test commands are executable or marked as requiring setup.

## References

- Canonical implementation: `src/commands/hf-testmap.ts`
- Agent: `test-strategist`
