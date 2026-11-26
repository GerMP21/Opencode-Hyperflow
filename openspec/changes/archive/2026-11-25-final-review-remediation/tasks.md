# Tasks

## 1. Decision approval invalidation

- [x] 1.1 Add a plan-only invalidation helper and call it from `hf_write_atomic_decision` after the decision is written, re-reading state and doing nothing when no state exists; verify a late decision turns `planApproved` false and leaves `specsApproved` true.
- [x] 1.2 Add tests for a decision after approval, a decision before approval, a project with no state, and the re-plan feedback decision; verify `tests/tools/` and `tests/workflows/commands/replan.test.ts`.
- [x] 1.3 Confirm the change-workflow specs are unaffected, because bugfix and refactor do not write decisions through this tool; verify their suites.
- [x] 1.4 Document the rule in `docs/safety.md` and `docs/commands.md`: a new decision invalidates the plan approval, not the spec approval; verify `npm run docs:check`.

## 2. Plan-approval truth in the gate

- [x] 2.1 Make `planApproved` read the current boolean only and remove the historical-record fallback; update the gate detail text to say the current approval is missing.
- [x] 2.2 Add a test with a cleared boolean and a historical approved record: the gate fails and names the missing current approval; verify `tests/tools/verification.test.ts`.
- [x] 2.3 Confirm implementation entry and the gate agree in the same state; verify `tests/core/workflow/kernel.test.ts` and the verification suite.
- [x] 2.4 Note the migration in the changelog: a project with only a historical record re-approves the plan.

## 3. Gate configuration preservation

- [x] 3.1 Replace the whole-file gate write with a merge that updates evaluated status fields, keeps configured `command`, `required`, `threshold`, and `maximum`, and keeps unevaluated entries; verify `npm run typecheck`.
- [x] 3.2 Add tests for a configured command on a process gate, an unevaluated entry, and an updated status; verify the merged document parses as `QualityGatesSchema`.
- [x] 3.3 Document that `quality-gates.json` is configuration plus the latest status, and that verification merges rather than replaces; verify `npm run docs:check`.

## 4. Re-plan failure atomicity

- [x] 4.1 Capture the initial phase and restore it, together with approval and status, on comparison, validation, and activation failures; verify `npm run typecheck`.
- [x] 4.2 Reset the successor to `draft` when activation fails after it was marked active; verify the failure path writes nothing active.
- [x] 4.3 Extend the forced-failure tests to assert the restored phase, the draft successor, and the retained feedback decision.
- [x] 4.4 Document the failure behavior on `/hf-replan`; verify `npm run docs:check`.

## 5. Publish hardening

- [x] 5.1 Publish with `--ignore-scripts` in the release workflow and keep `prepublishOnly` for local publishes; verify the workflow parses.
- [x] 5.2 Extend the workflow test to assert `--ignore-scripts`, the verify job as the gate, and the absence of the gate in the publish step.
- [x] 5.3 Add workflow-level `permissions: contents: read` to CI; verify the workflow parses.
- [x] 5.4 State the split in `docs/plugins.md` and the changelog; verify `npm run docs:check`.

## 6. npm identification

- [x] 6.1 Re-enter npm through Node only when the `npm_execpath` basename is npm's CLI, otherwise fall back to the npm binary; verify `npm run typecheck`.
- [x] 6.2 Extend the invocation tests with an npm path, a pnpm-style path, and the Windows fallback; verify `tests/scripts/npm-invocation.test.ts`.
- [x] 6.3 State the npm-only contract in `docs/plugins.md`; verify `npm run docs:check`.

## 7. Host diagnostics precedence

- [x] 7.1 Read the packaged host range first, return the project declaration as a detail, and fall back to the project only when the packaged range is missing.
- [x] 7.2 Add tests for a differing project declaration, a missing packaged range, and a packaged mismatch; verify `tests/installer/doctor.test.ts`.
- [x] 7.3 Update the doctor text in `docs/plugins.md` and `docs/troubleshooting.md`; verify `npm run docs:check`.

## 8. Documentation truth

- [x] 8.1 Correct the `.hyperflow/` tree descriptor to sixteen gates plus the optional browser gate, and name the browser gate in the verify section; verify the page reads correctly.
- [x] 8.2 Add a docs check that extracts the seeded gate count from the tree descriptor and compares it with the schema gate ids plus the browser gate, and that the verify section names the browser gate; verify a planted wrong count fails.
- [x] 8.3 Record every behavior change from this series in the unreleased notes: approval invalidation, re-plan atomicity, gate merge, publish hardening, npm identification, and host diagnostics.
- [x] 8.4 Verify `tests/package/package-metadata.test.ts`, `tests/scripts/docs-check.test.ts`, and `npm run docs:check`.

## 9. Internal cleanups

- [x] 9.1 Skip the state write when the spec invalidation helper returns the same state; verify the spec tests and one observed write count.
- [x] 9.2 Narrow `verification-support.ts` exports to what the two consumers import; verify `npm run typecheck` and `npm run lint`.
- [x] 9.3 Parse a failing command gate once and reuse the result; verify the verification suite.
- [x] 9.4 Replace the single-file copy in the release runner with a named shared-module list; verify `npm run release:check`.
- [x] 9.5 Rename the moved browser test's temp prefix; verify the test.

## 10. Integration verification

- [x] 10.1 Run `npm run verify` and record exit 0 with the test count and release-check total.
- [x] 10.2 Run the offline release check and record exit 0.
- [x] 10.3 Re-run the probes: a late decision clears the plan approval only; the gate fails on a cleared boolean with a historical record; the gate file keeps a configured command after verification.
- [x] 10.4 Re-run the install-and-list live host check and record that the plugin loads and lists the registry tool set.
- [x] 10.5 Record that the release-branch matrix remains deferred and is the last unobserved result.

## Workflow follow-up

- Commit the change in logical groups with single-quoted messages; do not push unless asked.
- Archive `release-readiness-remediation`, then `release-blocker-remediation`, then this change.
- Cut `1.0.0` only after the release-branch matrix is green.
