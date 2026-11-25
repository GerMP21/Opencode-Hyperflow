# Design

## Context

The review of `3923e20` established the concrete failure modes; see `proposal.md` for why. The constraints that shape the approach:

- `specsApproved` is written only by `/hf-clarify`; `hf_write_atomic_spec` (`src/tools/prd.ts:285`) and `hf_resolve_question` (`src/tools/hf_resolve_question.ts:55`) can rewrite project specs, and the implementation phase permits `.hyperflow/**` writes.
- `IMPLEMENTATION` entry checks the flag, not the specs (`src/core/workflow/index.ts:190`).
- `bugfix.ts` and `refactor.ts` write their own change-scoped specs with `repository.writeSpec`, and rely on the project approvals remaining true to enter `IMPLEMENTING`.
- `runReplanCommand` clears `planApproved` immediately after the reject transition (`replan.ts:23`), before the comparison, supersede write, and validation.
- `hf_verify_project` is a ~450-line function inside a 1,003-line file; the gate blocks share a `recordGate`/`settingsFor` context.
- `scripts/release-checks/helpers.ts` and `scripts/audit-production.mjs` spawn `npm` without a shell; `scripts/run-release-check.mjs` already uses `shell: process.platform === "win32"`.
- `doctor.readHostContract` returns the declared range and treats any 2.x as supported.
- `vitest.config.ts` raises the global timeout to 20 s because four process-spawning tests timed out under load.

## Goals / Non-Goals

**Goals:**

- Make the specification approval impossible to inherit after the spec set changes, without touching change-workflow approvals.
- Make a failed re-plan a no-op for the predecessor's approval and status.
- Make every reviewed cross-platform claim executable by the gate.
- Leave `testing.ts` under the size boundary with the gate behavior unchanged.

**Non-Goals:**

- Re-architecting the approval model into per-artifact grants; the boolean flags plus invalidation are sufficient for this release.
- Cutting `1.0.0`, publishing, or observing the Windows runner (release-branch steps).
- Reworking the change-workflow approval semantics.

## Decisions

### D1. Invalidation lives in the writers, and project spec writes are phase-scoped

A single helper `invalidateApprovalsForProjectSpecChange(state)` clears `specsApproved` and `planApproved`. It is called by `hf_write_atomic_spec` and by `hf_resolve_question` when it rewrites a spec, after the write succeeds. The same two entry points check `permissionPhaseFor(state.phase)` and refuse unless it is `PRD_INGESTION` or `SPEC`, returning a structured refusal that names the phase.

`bugfix.ts` and `refactor.ts` keep writing through `repository.writeSpec` and are deliberately exempt: their spec is the approval object for the change, and clearing the project approval would lock them out of `IMPLEMENTING`.

*Alternative rejected:* re-checking the current task's spec set at `IMPLEMENTING` entry. It closes the entry path but not re-entry while already implementing, and it requires loading tasks inside `blockersFor`, which currently takes state only. The writer-side invalidation is smaller and closes both.

*Consequence to test:* clearing both flags means re-approving specs alone is not enough; the plan must be re-approved. That is intended: a plan that does not cover the new spec is not a valid plan.

### D2. Re-plan captures and restores the predecessor state

Before the reject transition, capture `planApproved` and the predecessor's frontmatter status. On any failure after the reject, restore the captured approval with `writeState`. The supersede write moves to after the successor validates, just before activation, so a failure before that leaves the predecessor untouched.

A small helper `restorePredecessor()` runs in each early-return path; the happy path with `approve: false` intentionally keeps the approval cleared so the new version needs confirmation.

*Alternative rejected:* clearing the approval only at activation. Between the reject and activation, the new draft would inherit the old approval, which is the hole the previous change closed.

### D3. A missing browser owner fails the gate

`hf_verify_project` resolves `browserRepo`; when the name is present and the workspace lookup returns nothing, it records `browserE2ePasses` as `failed` with `BROWSER_REPOSITORY_MISSING` and does not spawn the command. When the name is absent, the suite runs in the primary repository as before.

### D4. Verification gates move to their own module

New `src/tools/verification-gates.ts` exports `evaluateVerificationGates(context)` where the context carries `root`, `repository`, `state`, `tasks`, `testMap`, `gateConfig`, `parsedFailures`, and the evidence writer, and returns `{ gates, parsedFailures, logs }`. `hf_verify_project` keeps the setup, the report assembly, the state write, and the workspace roll-up.

The 17 blocks move mechanically; their assertions are already covered by `tests/tools/verification.test.ts` and the 22 release checks. `testing.ts` should land near 500–600 lines.

### D5. npm is invoked through the running Node, not a shell

A helper resolves `{ command, args }`:

- when `process.env.npm_execpath` is set (always true under `npm run`), use `process.execPath` with `[npm_execpath, ...args]`;
- otherwise use `npm` with `shell: true` only on Windows, and the plain binary elsewhere.

Both the release-check runner and the production audit use it, so a path with spaces is never re-parsed by a shell. `tar` is an executable on every supported platform and stays a direct spawn.

### D6. Diagnostics compare the declared minor to the audited minor

`AUDITED_HOST_MINOR = "2.3"` is exported next to the parser. `readHostContract` returns `{ contract, minor, supported, audited }`, where `supported` means the declared minor equals the audited minor. A newer 2.x returns a warning check (`OPENCODE_HOST_MINOR_MISMATCH`) that names both values; an older major still fails. The release test keeps asserting the installed package minor.

### D7. Workflow permissions are job-scoped

`permissions: contents: read` at the workflow level; `id-token: write` and `NODE_AUTH_TOKEN` only on the publish job; `HYPERFLOW_REQUIRE_AUDIT: "1"` on both jobs. The workflow test parses the `publish:` block and asserts its tag check, audit env, and token permission, rather than searching the file.

### D8. Repository hygiene is enforced by the ignore file and a test

`.gitignore` gains `.hyperflow/telemetry/`, `.hyperflow/verification/`, `.hyperflow/backups/`, and `.hyperflow/audit.log`. The committed summary is removed. A test asserts those patterns exist, so a later edit cannot silently re-add the files.

### D9. Test timeouts are scoped

The global 20 s timeout is removed. The four tests that time out under load (lifecycle repair budget, lifecycle completion, verification stack fixture, implement journey) get an explicit 20 s budget; the fuzz replay test already has one.

## Risks / Trade-offs

- **Invalidating the plan approval surprises an existing project** → the next `/hf-plan --approve` or `/hf-replan --approve` restores it, and the refusal names both missing approvals.
- **The verification extraction changes behavior silently** → no assertions move; the test and release-check suites are the contract. If a block is hard to move, keep it in `hf_verify_project` rather than weaken it.
- **Windows npm invocation differs from Linux** → the `npm_execpath` path is the same on all platforms; the shell fallback exists only for direct `node` runs.
- **Scoped timeouts re-introduce flakes on a loaded host** → the four budgets are explicit and visible; a future flake names the test.
- **Moving `browser-mcp` to core touches imports in three places** → no logic changes; the existing tests move with it.

## Migration Plan

No state or artifact format changes. A project that already added a spec after approval keeps its stale flag until the next spec write; the release notes state that re-ingesting or editing a spec invalidates the approvals, and the status output already reports the missing approvals at implementation entry.

## Open Questions

None. The host-mismatch behavior was decided (report it), and the change-workflow exemption is explicit.

## Verification status

Recorded when the change was implemented:

- `npm run verify` exit 0 — 84 test files / 720 tests; release check 22/22.
- Offline release check exit 0 — the packed-install step materialises locally and the installed CLI and shim load.
- Approval probe: a late spec write in `SPEC_DRAFTED` clears both approvals, and the same write in `IMPLEMENTING` is refused.
- Live OpenCode 2.3.0: the plugin loads and the session lists all 43 registry tools.
- Windows matrix leg: deferred to the release branch by decision. npm is now invoked through `npm_execpath` with a Windows shell fallback, so the leg no longer depends on `.cmd` resolution.
