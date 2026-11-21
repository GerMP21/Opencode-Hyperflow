---
name: property-test-generator
description: Generates invariant-based property tests whose inputs are executed by a real harness
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill when behavior must hold across a whole input space rather than a handful of examples, and when generated cases must actually reach the code under test.

## Invariant Selection

Choose properties that are true by definition of the feature, for example:

- Serialization round trips: decode(encode(x)) equals x.
- Idempotency: applying the same operation twice equals applying it once.
- Validation boundaries: accepted inputs satisfy the documented constraint; rejected inputs violate it.
- Authorization invariants: a caller without the required permission never receives the protected result.
- Ordering invariants: outputs are sorted, stable, or total as specified.

Each property names the spec or acceptance criterion it enforces.

## Harness Rules

- Attach every generator to a harness function that calls the real target and evaluates the property; a generator that only produces values beside the code is not a property test.
- Report the failing input in the failure message, then re-run that input as a fixed regression case.
- Enable shrinking where the framework supports it, so a failing case reduces to a minimal input.
- Keep generators constrained to valid domains; use explicit invalid-input generators for rejection properties.
- Bound generation size and runtime so the suite stays in the normal test budget.
- Record the seed for every run and print it on failure, so a run can be replayed exactly.

## Output

- Property tests in the suite path recorded under `property` in `.hyperflow/test-map.json`.
- One property per test, named after the invariant it enforces.
- Seed and failing-input evidence referenced from the task's verification notes.

## Quality Checklist

- Every generated case is passed to the target under test.
- Each property is falsifiable and traces to a spec ID.
- A failing input is reproducible from the recorded seed alone.
- Shrinking is enabled or its absence is explained.
- The suite completes within the configured test budget.
