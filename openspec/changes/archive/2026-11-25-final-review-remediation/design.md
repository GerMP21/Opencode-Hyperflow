# Design

## Context

See `proposal.md` for motivation and `specs/` for the contract. The relevant facts from the review of `245881b`:

- `hf_write_atomic_decision` writes an accepted decision (`src/tools/prd.ts:338`) and never touches approvals; the tool is model-callable in every phase the path rules allow.
- The `planApproved` gate (`src/tools/verification-gates.ts:242`) counts any historical `approved` record, while `blockersFor` and `hf_activate_plan` trust only the boolean.
- `hf_verify_project` writes the evaluated gates over `.hyperflow/quality-gates.json` (`src/tools/testing.ts:216`), replacing the document.
- `runReplanCommand` restores approval and status on failure but leaves the phase at `PLAN_REJECTED`, and an activation failure leaves the successor marked active.
- `.github/workflows/release.yml` runs `npm publish` with `NODE_AUTH_TOKEN` on the step, so `prepublishOnly` re-runs the full gate with credentials.
- `npm-invocation.mjs` treats any `npm_execpath` as npm.
- `doctor.readHostContract` prefers the project declaration over the packaged range.
- `docs/commands.md:154` says the gate file holds sixteen gates; the installer seeds seventeen.

## Goals / Non-Goals

**Goals:**

- Make the plan approval single-sourced and impossible to inherit from history.
- Make a failed re-plan atomic from the user's point of view, not just for two fields.
- Keep the release gate and the publish credential scope disjoint.
- Make every shipped description and the release notes match the seeded state.

**Non-Goals:**

- Reworking the approval model into per-artifact grants.
- Deleting the re-plan draft or feedback decision on failure; they are history.
- Cutting `1.0.0` or running the matrix.

## Decisions

### D1. A decision clears the plan approval, not the spec approval

`hf_write_atomic_decision` re-reads state after the write and clears only `planApproved`. A decision does not change the specification set, so `specsApproved` stays. The helper is the same `invalidate` module, with a second function or a parameter selecting which flags to clear.

*Alternatives rejected:* clearing both (over-broad and would force a spec re-approval for a decision); re-validating the plan at implementation entry (heavier and does not cover verification). Change workflows do not write decisions through this tool; the re-plan feedback decision is written after the reject and therefore a no-op.

### D2. The gate trusts the boolean; records are history

`planApproved` becomes `state.approvals.planApproved === true`. The record fallback is removed. The command path always sets the boolean when it records an approval, so the fallback only ever rescues legacy or inconsistent state, and it is exactly what makes the report contradict the kernel.

*Migration note:* a project that has an approved record but a false flag will now fail `planApproved`; re-approving the plan through `/hf-plan --approve` or `/hf-replan --approve` restores it. This is the intended reading of "current approval".

### D3. Verification merges gate statuses into the existing configuration

Read `.hyperflow/quality-gates.json` before writing. For each evaluated gate, update `status`, `lastRunAt`, `details`, `value`, `evidence`, `durationMs`, and `command` only when the evaluator produced one; keep `required`, `threshold`, and `maximum` from the evaluated settings; keep a configured `command` when the evaluator produced null. Keep entries the evaluator did not reach, in their existing order, and append new evaluated gates. Parse the merged document with `QualityGatesSchema` before writing.

*Alternative rejected:* writing a separate status file. It cleanly separates config from state, but it moves the per-repository roll-up contract and the existing tests; the merge is smaller and preserves the file the docs describe.

### D4. Re-plan restores the phase and resets the successor

Capture `initialState.phase` and the predecessor status. On any failure after the reject, restore approval, status, and phase. On activation failure, also write the successor back as `draft`. The feedback decision and the draft remain.

*Alternative rejected:* deleting the draft and decision. They are the record of the attempt and may be useful for a retry.

### D5. CI publishes without lifecycle scripts

The publish job runs `npm publish --provenance --access public --ignore-scripts`, because the verify job is the gate and it has no registry token. `prepublishOnly` stays in the manifest for local publishes. The workflow test asserts `--ignore-scripts` and the absence of a second verify.

### D6. npm is identified, not assumed

`npmInvocation` re-enters npm through Node only when the `npm_execpath` basename matches npm's CLI (`npm-cli.js`, `npm-cli.cjs`, or `npm-cli.mjs`). Otherwise it falls back to the npm binary, with a shell on Windows. The tests cover npm, pnpm-style, and Windows fallback.

### D7. Diagnostics judge the packaged range

`readHostContract` reads the packaged manifest first, returns `projectDeclaration` as a detail, and uses the project declaration only when the packaged one is missing. The existing mismatch check applies to the range that was actually judged.

### D8. Docs truth is extended to seeded descriptors

`check-docs` gains a check that reads the `.hyperflow/` tree line for `quality-gates.json`, extracts its stated count, and compares it with `gateIds.length + 1` (the browser gate). The verify section must name the optional browser gate. The changelog check already fails future-tense and count/version drift; the unreleased-notes rule is enforced by the same review step that reads the diff, not by a new automated check.

### D9. Cleanups are mechanical

- Skip the state write when `invalidateApprovalsForProjectSpecChange` returns the same object.
- Export only what `testing.ts` and `verification-gates.ts` import from `verification-support.ts`; keep the rest module-private.
- Parse a failing run once in `evaluateCommandGate` and reuse the result.
- The release runner copies a named list of shared runtime modules.
- Rename the moved browser test's temp prefix.

## Risks / Trade-offs

- **A legacy project fails plan approval after D2** → the refusal names the missing approval and re-approving is one command; the migration note is in the design.
- **The merge in D3 keeps a stale `value` for an unevaluated gate** → statuses are what the roll-up reads; keeping the rest is better than deleting user configuration.
- **Restoring the phase in D4 can overwrite a concurrent status change** → the CLI is single-user and the operation is explicit; the previous behavior already wrote state in the same window.
- **`--ignore-scripts` in CI could hide a publish-time check** → the verify job runs the full gate on the same commit, and local publishes keep the lifecycle.
- **The npm identification could misclassify a future npm CLI name** → the fallback is the npm binary and a test names the accepted filenames.

## Migration Plan

No state or artifact format changes. Existing gate configuration is preserved by the merge. A project with an approved record and a false current flag must re-approve the plan; the changelog entry states this.

## Open Questions

None.

## Verification status

Recorded when the change was implemented:

- `npm run verify` exit 0 — 86 test files / 731 tests; release check 22/22.
- Offline release check exit 0 — the packed install still materialises locally.
- Decision probe: a decision recorded after plan approval clears `planApproved`, leaves `specsApproved` true, and keeps the active plan.
- Gate probes: a cleared flag with a historical record fails `planApproved`; a configured command and an unevaluated entry survive a verification write (tests).
- Live OpenCode 2.3.0: the plugin loads and lists all 43 registry tools.
- Release-branch matrix: still deferred; it is the last unobserved result and runs on the release pull request.
