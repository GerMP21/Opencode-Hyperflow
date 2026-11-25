# Proposal

## Why

The release-readiness review of `3923e20` found one governance bypass that defeats the specification gate, two state/scope defects in the new code, a cross-platform claim the tooling cannot satisfy, and a set of hygiene and hardening gaps. The tree cannot be tagged `1.0.0` while an approved project accepts new scope without a new approval, and the Windows leg of the new matrix fails before it tests anything.

## What Changes

- **Approval integrity (critical).** A project specification can currently be written during implementation, and `specsApproved` stays true, so the model can add scope after approval and build it. Project specification writes will be limited to the PRD-ingestion and spec phases, and any write that changes the project spec set will invalidate both the spec approval and the plan approval. Change-workflow specs (`SPEC-BUG-*`, `SPEC-REFACTOR-*`) stay exempt because their commands own their approvals.
- **Re-plan failure atomicity.** A re-plan clears the active plan approval before it writes or compares the successor. If it then fails, the project keeps an active but unapproved plan. The approval and the predecessor's status will be restored on every failure path.
- **Browser ownership is enforced, not inferred.** A test map that names an owning repository which no longer resolves will fail the browser gate with a named reason instead of running the suite in the primary root.
- **Verification is decomposed.** The 17 gate evaluators move out of `src/tools/testing.ts` (1,003 lines, one ~450-line function) into a focused verification module, leaving the tool as orchestration.
- **Cross-platform tooling works.** npm is invoked through `process.execPath` with `npm_execpath` when it is available, with a Windows-safe fallback, in both the production audit and the release checks. The matrix can then test code rather than fail on a `.cmd` resolution error.
- **Repository hygiene.** The generated `.hyperflow/telemetry/summary.json` leaves version control, and derived telemetry, verification, backup, and audit paths are ignored.
- **Host mismatch is reported.** `doctor` compares the declared host range to the audited minor and reports a mismatch instead of calling any 2.x supported.
- **Release workflow hardening.** The OIDC token permission moves to the publish job only, the publish job requires the audit, the workflow test checks the publish job itself, and jobs get a timeout.
- **Optional polish.** `/hf-verify` records every artifact it writes in its audit event, the static telemetry report shows exclusions, the unused phase-pair export and the misleading host type alias are removed or renamed, `browser-mcp` moves to `core`, the global 20 s test timeout is replaced by scoped budgets, and documented entry phases are brought in line with the transition table.

## Capabilities

### New Capabilities

None. The change corrects behavior owned by existing capabilities.

### Modified Capabilities

- `safety-approvals`: approval is invalidated when the approved specification set changes, and specification writes are phase-scoped.
- `tool-contracts`: a project-specification writer refuses outside the PRD-ingestion and spec phases.
- `plan-comparison`: a failed re-plan restores the predecessor approval and status.
- `browser-e2e`: a missing owning repository fails the browser gate instead of falling back.
- `plugin-host`: a host minor outside the audited range is reported.
- `workflow-telemetry`: the static report shows exclusions, and verification events name every artifact the command wrote.
- `docs-truth`: documented command entry phases match the transition table.
- `release-automation`: publishing uses least privilege and requires the production audit.

## Impact

- Code: `src/tools/prd.ts`, `src/tools/hf_resolve_question.ts`, `src/core/workflow/index.ts`, `src/workflows/commands/replan.ts`, `src/tools/testing.ts` (split), new `src/tools/verification-gates.ts`, `src/plugin/browser-mcp.ts` → `src/core/browser-automation.ts`, `src/installer/doctor.ts`, `src/tools/telemetry.ts`, `src/workflows/commands/verify.ts`.
- Tooling: `scripts/audit-production.mjs`, `scripts/release-checks/helpers.ts`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `vitest.config.ts`, `.gitignore`.
- Tests: approval invalidation, re-plan failure, browser ownership, host mismatch, report exclusions, workflow permissions, Windows invocation.
- Not in scope: cutting `1.0.0`, publishing, and the Windows runner result itself (it runs on the release branch, as deferred in `release-readiness-remediation`).
- Ordering note: this change shares capabilities with the still-active `release-readiness-remediation`. It avoids re-modifying the same requirement blocks; archive that change first so both deltas merge in order.
