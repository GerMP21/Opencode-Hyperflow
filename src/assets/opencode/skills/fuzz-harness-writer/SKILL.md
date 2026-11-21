---
name: fuzz-harness-writer
description: Builds bounded fuzz harnesses that execute generated inputs and replay from a recorded seed
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill to write a fuzz entry point that feeds generated inputs to the project's real target, reports what those inputs produced, and remains reproducible from its recorded run.

## Harness Rules

- Write an entry point that receives each generated input and calls the target under test; never place a corpus beside the code and call it a harness.
- Report outcomes obtained by executing the inputs, not by re-running the existing test command.
- Report the exact input and observed outcome when a case errors or violates its property.
- Catch target exceptions inside the harness so one failing case is reported, attributed, and the run continues or stops deliberately.
- Keep the harness free of production changes; a defect it finds becomes a bug spec and a regression test.
- Add every reproduced failing input to the permanent regression suite.

## Modes and Budgets

- `smoke`: at most 100 cases within 60 seconds; it must stop at the limit and report the cases actually exercised.
- `targeted`: at most 1000 cases, aimed at one entry point or one property.
- `deep`: at most 10000 cases and only after explicit user approval; refuse the run and name the missing approval otherwise.
- Pass the mode and budget to `hf_run_fuzz` rather than calling the fuzzer directly.
- Report the exercised count as the number of inputs passed to the target, never as a configured limit.

## Reproducibility

- Record the seed, the generated inputs, and the observed failures for every run.
- Generate from the recorded seed alone; the same seed must produce the same inputs and the same failures.
- Keep the seed and the harness revision together in the run record, because changing the harness changes the input stream.

## Output

- Harness source in the suite path recorded under `fuzz` in `.hyperflow/test-map.json`.
- Run evidence under `.hyperflow/verification/fuzz.log`, including mode, seed, exercised count, and failures.

## Quality Checklist

- Generated inputs are passed to the target and their outcomes reported.
- Smoke mode respects both its case and time budget.
- Deep mode is refused without explicit approval.
- A recorded seed replays the same inputs and failures.
- Any failure names the input, the outcome, and the linked spec or bug ID.
