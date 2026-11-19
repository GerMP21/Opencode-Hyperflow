<!-- hyperflow-managed version=1 -->
---
name: aat-test-writer
description: Enforces Arrange/Act/Assert test structure with one primary operation per test
---

## Purpose

Use this skill to write clear tests that separate setup, behavior execution, and verification.

## Arrange/Act/Assert Rules

- **Arrange**: Set up fixtures, inputs, mocks, environment, database state, and expected values.
- **Act**: Perform one operation that represents the behavior under test.
- **Assert**: Verify the observable behavior, state change, output, event, or error.

## Instructions

- Keep the Act section to one primary operation.
- Avoid multiple unrelated Acts in one test.
- Use descriptive test names that state the behavior and condition.
- Keep assertions focused on the behavior being tested.
- Do not assert private implementation details when public behavior is available.
- Prefer deterministic fixtures and explicit inputs.
- Split tests when setup, action, or assertions cover unrelated behaviors.

## Test Template

```text
test "[behavior] when [condition]" {
  // Arrange: create inputs and preconditions
  // Act: execute one operation
  // Assert: verify observable behavior
}
```

## Quality Checklist

- A reader can identify Arrange, Act, and Assert sections immediately.
- The test fails for one clear behavioral reason.
- Fixture setup is not mixed with assertions.
- The Act section is not a sequence of unrelated operations.
