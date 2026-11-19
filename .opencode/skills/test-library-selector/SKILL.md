<!-- hyperflow-managed version=1 -->
---
name: test-library-selector
description: Selects testing tools dynamically from repo conventions, dependencies, stack, framework defaults, and ecosystem standards
---

## Purpose

Use this skill to choose appropriate testing tools without imposing unnecessary dependencies or ignoring existing project conventions.

## Decision Order

Choose testing tools in this order:

1. **Existing repo conventions**: test files, scripts, config files, CI commands, and documented workflow.
2. **Existing dependencies**: packages already installed in the project.
3. **User-declared stack**: explicit stack choices from specs, decisions, or user answers.
4. **Framework defaults**: official or common defaults for the detected framework.
5. **Minimal ecosystem standard**: smallest widely accepted option for the language/ecosystem.
6. **User override**: apply explicit user preference when it conflicts with the automatic choice.

## Language Matrix

| Language | Unit Test Default | Integration/E2E Default | Notes |
| --- | --- | --- | --- |
| TypeScript/JavaScript | Existing Vitest/Jest/Node test runner; otherwise Vitest for app/library code | Playwright for browser E2E, Supertest or framework-native tools for HTTP | Prefer package scripts already present. |
| Python | Existing pytest/unittest; otherwise pytest | pytest with framework test client, Playwright for browser E2E | Prefer pytest when no convention exists. |
| Go | `go test` standard library | `go test` with httptest/testcontainers when already used | Avoid adding frameworks unless repo already uses them. |
| Java | Existing JUnit/TestNG; otherwise JUnit 5 | Spring Test/Testcontainers when stack indicates | Respect Maven/Gradle conventions. |
| Rust | `cargo test` standard library | `cargo test` integration tests; proptest only when property testing is needed | Prefer built-in cargo workflows. |

## Output Requirements

Return:

- Selected test tools by test level.
- Evidence for the choice.
- Commands to run.
- Config files or package scripts used.
- Alternatives rejected and why.
- Any unresolved stack questions.

## Quality Checklist

- Selection is backed by repository evidence or explicit user/PRD decisions.
- No new dependency is recommended when an adequate existing tool is present.
- Commands are runnable in the current project.
- The choice supports the acceptance criteria and expected test types.
