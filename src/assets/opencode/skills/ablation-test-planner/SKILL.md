---
name: ablation-test-planner
description: Plans behavior-targeted ablation runs that prove tests catch a removed safeguard
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill to plan and run ablations that remove one real safeguard, confirm the targeted tests fail, and restore the source byte-for-byte before any result is reported.

## Behavior Targets

Ablation targets a named behavior in the source, not an arbitrary text match. Valid targets include:

- An authentication guard or credential check.
- A tenant or ownership filter on a query.
- An input validation or sanitization step.
- A password hash or key-derivation call.
- A 2FA or second-factor verification.
- A payment amount or currency check.
- An idempotency check on a write.
- A permission policy or role gate.

If the requested target cannot be resolved to such a behavior, refuse the run with a reason and modify nothing.

## Mutation Rules

- Prefer structural mutation of the syntax tree, which is the v1.0 default for supported source types.
- Fall back to a string patch only when the file cannot be handled structurally, and record the fallback plus its reason.
- Change one behavior per mutant; do not bundle unrelated edits.
- Record each mutant with the behavior it removed, its location, and the mutation mode used.
- Add no new dependency to obtain structural mutation.
- Keep an exact copy of the original bytes before the first mutant is applied.

## Execution Rules

- Run the targeted tests from `.hyperflow/test-map.json` through `hf_run_ablation`, not the whole suite.
- A mutant is caught when at least one targeted test fails; a mutant whose tests all pass is not caught.
- Restore the original bytes after every mutant and after any failure or interruption, then verify the restored file matches the original before reporting anything.
- Report an unrestored file as a failed run, never as a successful ablation.
- Record evidence for the `ablationSensitive` gate.

## Output

- Ablation plan naming targets, mutants, mode, and the tests expected to catch each.
- Run results per mutant, each with caught or not-caught, mode, and restoration verification.

## Quality Checklist

- Every target resolves to a real behavior.
- Mutation mode and fallback reason are recorded.
- The source hash matches the original after the run.
- Results are per-mutant and never aggregated into a single unqualified pass.
