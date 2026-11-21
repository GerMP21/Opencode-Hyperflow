---
name: fixture-factory
description: Builds deterministic fixtures and factories that keep tests isolated and readable
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill whenever a test needs input data, records, or environment setup, so fixtures stay explicit, minimal, and reusable across unit, integration, and property tests.

## Construction Rules

- Build fixtures through factory functions with overridable defaults, not copy-pasted literals.
- Make every factory deterministic: fixed IDs, fixed timestamps, fixed ordering, and no wall-clock or ambient randomness.
- Allow randomness only for property and fuzz inputs, and only with an explicit seed supplied by the caller.
- Give each factory a name that states what valid object it produces, such as `buildUser` or `validInvoice`.
- Add named variants for edge shapes (empty, maximum length, expired, unauthorized) instead of boolean flags scattered at call sites.
- Construct only the fields the test reads; let unrelated fields fall back to defaults.
- Validate factory output against the project's schema when one exists, so invalid fixtures fail loudly.

## Isolation Rules

- Never mutate shared module-level fixture state; return a fresh object per call.
- Create files, databases, and temp directories per test, and remove them in teardown even when the test fails.
- Never depend on test execution order or on data left by a previous test.
- Keep secrets and real credentials out of fixtures; use obviously fake values.
- Reuse one builder for both the happy path and negative cases rather than duplicating setup.

## Output

- Factories in the project's existing test-support location; if none exists, place them beside the suite named in `.hyperflow/test-map.json`.
- One exported factory per entity, with exported defaults and variants.
- Teardown helpers for anything the factory allocates outside memory.

## Quality Checklist

- Running the same test twice yields identical fixture values.
- No factory reads the clock, network, or environment without an explicit override.
- Teardown runs on failure paths.
- Tests read as intent, with setup details hidden behind factory names.
- No fixture value is reused mutably across tests.
