# Proposal

## Why

The final review of `245881b` found that the approval-integrity fix has a sibling: a decision recorded after the plan approval is built without a new grant. It also found that the verification report can contradict the kernel about plan approval, that verification rewrites the gate configuration it did not evaluate, that the publish job re-runs the full gate with the registry token in scope, and that two shipped descriptions and the release notes no longer match the code. These are the last blockers before the `1.0.0` cut.

## What Changes

- **A decision invalidates the plan approval.** `hf_write_atomic_decision` writes an accepted decision; when one is recorded after the plan approval, the plan approval is cleared and the specification approval is left alone, because the spec set did not change. Verification and the next implementation entry then report the missing plan approval. Decisions written during planning are a no-op, and the re-plan feedback decision is already covered by the re-plan reject.
- **Plan approval is judged from the current approval state.** The `planApproved` gate currently accepts any historical `approved` record, so a cleared flag can still report passed while the kernel refuses `IMPLEMENTING`. The boolean becomes the current truth; approval records remain history and never substitute for it.
- **Verification preserves gate configuration.** Writing the evaluated gates back to `.hyperflow/quality-gates.json` will merge statuses into the existing document, so a configured `command` on a process gate, an unrated field, or a gate the evaluator did not reach is not silently discarded. User-editable required-ness, thresholds, and maximums stay authoritative.
- **A failed re-plan leaves no active successor.** The previous fix restored the predecessor approval and status; this one also restores the phase, keeps the new version a draft, and resets a successor that was marked active before a failed activation. The feedback decision and draft remain as history.
- **The publish job does not re-run the gate with credentials.** CI publishes with `--ignore-scripts`, because the `verify` job already ran the full gate on the same commit. `prepublishOnly` stays for local publishes. The verify job keeps read-only contents and no registry token, and CI gains a workflow-level `contents: read` default.
- **The release tooling only re-enters npm when it is npm.** `npm_execpath` is used when it points at npm's CLI; under pnpm or Yarn the helper falls back to the npm binary instead of passing npm arguments to another package manager.
- **Host diagnostics prefer the packaged range.** `doctor` compares the range the plugin actually ships with, and reports a project devDependency that differs as a detail instead of letting an unrelated declaration decide the verdict.
- **Documentation and release notes match the seeded state.** The `.hyperflow/` tree descriptor says sixteen gates plus the optional browser gate, the verify section names the browser gate, and the Unreleased notes record this change.
- **Small cleanups.** The spec writer skips a state write when no approval changed, the verification support module narrows its exports, a failing command gate parses its failures once, the release runner copies a named shared-module list instead of one file, and the moved browser test stops carrying the old module name.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `safety-approvals`: an accepted decision invalidates the plan approval, with the specification approval and change-workflow decisions handled explicitly.
- `quality-gates`: plan approval is judged from the current approval state; gate configuration survives a verification write.
- `plan-comparison`: a failed re-plan restores the phase and leaves no successor active.
- `release-automation`: publish does not re-run the gate with credentials, CI defaults to read-only contents, and the tooling identifies npm before re-entering it.
- `plugin-host`: host diagnostics prefer the packaged range and report a differing project declaration.
- `docs-truth`: seeded file descriptors match their contents, and the unreleased notes record each merged behavior change.

## Impact

- Code: `src/tools/prd.ts`, `src/tools/verification-gates.ts`, `src/tools/verification-support.ts`, `src/tools/testing.ts`, `src/workflows/commands/replan.ts`, `src/installer/doctor.ts`.
- Tooling: `scripts/npm-invocation.mjs`, `scripts/run-release-check.mjs`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`.
- Docs: `docs/commands.md`, `docs/safety.md`, `CHANGELOG.md`.
- Tests: decision invalidation, gate truth, configuration merge, re-plan failure phase, publish workflow, npm identification, doctor precedence, docs.
- Ordering: this is the third active change. Archive `release-readiness-remediation`, then `release-blocker-remediation`, then this one, so deltas that touch the same capabilities merge in order.
