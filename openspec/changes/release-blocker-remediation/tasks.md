# Tasks

## 1. Approval integrity

- [x] 1.1 Add `invalidateApprovalsForProjectSpecChange(state)` that clears `specsApproved` and `planApproved`, and call it from `hf_write_atomic_spec` after the spec is written; verify a new spec turns both flags false.
- [x] 1.2 Call the same invalidation from `hf_resolve_question` when it rewrites a spec; verify a resolved question that edits a spec clears both flags and a question-only resolution does not.
- [x] 1.3 Refuse `hf_write_atomic_spec` outside `PRD_INGESTION` and `SPEC` using `permissionPhaseFor`, with a structured refusal naming the owning phase; verify the call is refused in `IMPLEMENTING` and allowed in `SPEC_DRAFTED`.
- [x] 1.4 Confirm `bugfix.ts` and `refactor.ts` remain exempt by writing their change-scoped specs through the repository, and add a test asserting their project approvals are unchanged; verify `tests/workflows/commands/bugfix.test.ts` and `refactor.test.ts`.
- [x] 1.5 Add a test that re-approving specs after a late write still reports the missing plan approval at implementation entry; verify `tests/core/workflow/kernel.test.ts` and `tests/tools/planning.test.ts`.
- [x] 1.6 Document the invalidation rule in `docs/safety.md` and `docs/commands.md`, including the change-workflow exemption; verify `npm run docs:check`.

## 2. Re-plan failure atomicity

- [x] 2.1 Capture the predecessor approval and status before the reject transition in `runReplanCommand`; verify `npm run typecheck`.
- [x] 2.2 Restore the captured approval on every failure after the reject, and move the supersede write to after the successor validates; verify a failed comparison leaves the predecessor active, approved, and unsuperseded.
- [x] 2.3 Add tests for a failed comparison and an invalid successor: in both cases the predecessor keeps its approval and status, the new version stays inactive, and the phase is restored; verify `tests/workflows/commands/replan.test.ts`.
- [x] 2.4 Keep the unconfirmed-success path clearing the approval, and keep the existing activation test green; verify the full replan suite.

## 3. Browser ownership

- [x] 3.1 Fail `browserE2ePasses` with `BROWSER_REPOSITORY_MISSING` when `browserRepo` names an unregistered repository, without spawning the command; verify `tests/workflows/commands/verify.test.ts` with a stale repository name.
- [x] 3.2 Keep the primary-repository path when `browserRepo` is null, and keep the scoped-run test green; verify the browser gate tests.

## 4. Verification decomposition

- [x] 4.1 Create `src/tools/verification-gates.ts` with the context type and move the 17 gate evaluators out of `hf_verify_project`; verify `npm run typecheck`.
- [x] 4.2 Leave `hf_verify_project` with setup, report assembly, state write, and the workspace roll-up; verify `wc -l src/tools/testing.ts` is under 700 and the function is under 150 lines.
- [x] 4.3 Run `tests/tools/verification.test.ts` and the release check unchanged; verify no gate assertion was weakened.
- [x] 4.4 Record the module boundary in `docs/architecture.md`; verify `npm run docs:check`.

## 5. Cross-platform npm invocation

- [x] 5.1 Add a shared invocation helper that uses `process.execPath` with `npm_execpath` when present, and a Windows shell fallback otherwise; verify unit coverage for both branches.
- [x] 5.2 Use the helper in `scripts/release-checks/helpers.ts` and `scripts/audit-production.mjs`; verify `npm run audit:prod` and `npm run release:check` still pass on Linux.
- [x] 5.3 Add a test that the helper never returns a bare `npm` when `npm_execpath` is set; verify `tests/scripts/`.
- [x] 5.4 State the Windows behaviour in `docs/plugins.md` (the matrix runs on the release branch); verify `npm run docs:check`.

## 6. Repository hygiene

- [x] 6.1 Remove `.hyperflow/telemetry/summary.json` from version control and add ignore rules for telemetry, verification, backups, and the audit log; verify `git status --short` stays clean after `node dist/cli.js status --metrics`.
- [x] 6.2 Add a test asserting the four ignore patterns exist; verify `tests/package/package-metadata.test.ts`.
- [x] 6.3 Note the ignore rule in the release procedure; verify `npm run docs:check`.

## 7. Host minor mismatch

- [x] 7.1 Add `AUDITED_HOST_MINOR = "2.3"` and make `readHostContract` return the declared minor and whether it matches; verify `npm run typecheck`.
- [x] 7.2 Emit `OPENCODE_HOST_MINOR_MISMATCH` for a declared 2.x outside the audited minor, and keep `OPENCODE_HOST_SUPPORTED` for 2.3; verify `tests/installer/doctor.test.ts` with `^2.4.0` and `~2.3.2`.
- [x] 7.3 Update the doctor output text in `docs/plugins.md` and `docs/troubleshooting.md`; verify `npm run docs:check`.

## 8. Release workflow hardening

- [x] 8.1 Set workflow-level `permissions: contents: read`, move `id-token: write` to the publish job, and add `HYPERFLOW_REQUIRE_AUDIT: "1"` to the publish job; verify the workflow parses.
- [x] 8.2 Rewrite `tests/scripts/release-workflow.test.ts` to parse the `publish:` block and assert its tag check, audit env, token permission, and `needs: verify`.
- [x] 8.3 Add `timeout-minutes` to the CI and release jobs; verify both workflows parse.

## 9. Optional polish

- [x] 9.1 Add `quality-gates.json` and `workspace-gates.json` to `/hf-verify`'s `artifactsChanged`; verify the recorded event lists them.
- [x] 9.2 Render the exclusion total and per-reason counts in the static telemetry report; verify `tests/tools/telemetry.test.ts` and a report fixture.
- [x] 9.3 Remove the unused `illegalPhaseTransitions` export and rename `HostSkillEditor` to `HostSkillInfo`; verify `npm run typecheck` and the transition tests.
- [x] 9.4 Move `browser-mcp.ts` to `src/core/browser-automation.ts` and update the plugin, doctor, and test imports; verify the browser tests and `npm run check:phases`.
- [x] 9.5 Replace the global 20 s vitest timeout with explicit budgets on the four process-spawning tests; verify three consecutive full runs are green.
- [x] 9.6 Bring the documented entry phases for `/hf-init`, `/hf-spec`, and `/hf-load-prd` in line with the transition table; verify `npm run docs:check`.

## 10. Integration verification

- [x] 10.1 Run `npm run verify` and record exit 0 with the test count and release-check total.
- [x] 10.2 Run the offline release check and record exit 0.
- [x] 10.3 Re-run the approval bypass probe: a late spec write is refused in `IMPLEMENTING`, and a spec write in `SPEC_DRAFTED` clears both approvals.
- [x] 10.4 Re-run the install-and-list live host check and record that the plugin loads and lists the registry tool set.
- [x] 10.5 Record that the Windows matrix leg remains deferred to the release branch, with the npm invocation now platform-correct.

## Workflow follow-up

- Commit the change in logical groups with single-quoted messages; do not push unless asked.
- Archive `release-readiness-remediation` first, then this change, so the shared capability deltas merge in order.
- Cut `1.0.0` only after the release-branch matrix is green.
