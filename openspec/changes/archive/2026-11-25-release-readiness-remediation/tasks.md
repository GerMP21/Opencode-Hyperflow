# Tasks

## 1. Dependency and host-surface hygiene

- [x] 1.1 Raise `zod` to `^4.6.7` in `package.json` and refresh `package-lock.json`; verify `npm ls zod` reports 4.6.7 or newer and `npx vitest run` still passes.
- [x] 1.2 Pin `@opencode/plugin` to `~2.3.2`; add `tests/plugin/host-version.test.ts` asserting the manifest range is the pinned minor and the installed version matches it, so a lockfile refresh that moves the host fails the suite.
- [x] 1.3 Extract the advisory classifier into `scripts/audit-lib.mjs` with `classifyAudit(report)` returning direct high/critical findings, transitive findings with their owning package, and stale allowlist entries; cover each branch with `tests/scripts/audit-production.test.ts`.
- [x] 1.4 Add `scripts/audit-production.mjs` and an `audit:prod` npm script that uses the classifier, honours `HYPERFLOW_REQUIRE_AUDIT=1`, and reports `skipped (offline)` when the registry is unreachable; verify it exits 0 on the current tree and fails on a fixture with a direct high advisory.
- [x] 1.5 Add `audit:prod` to `npm run verify` after `check:phases`; verify `npm run verify` exits 0 with network and that `npm_config_offline=true npm run verify` reports the skip without failing.

## 2. Telemetry versioning and the status summary

- [x] 2.1 Add an optional `version` to `AuditEventSchema` and write the current event version from `ArtifactRepository.appendAuditEvent`; verify a newly written line carries the version and an older line without one still parses.
- [x] 2.2 Version the telemetry reader: default a missing version to 1, refuse a newer one, and count `unattributable`, `unreadable`, and `unsupported` exclusions in `TelemetrySummary`; extend `tests/tools/telemetry.test.ts` with a mixed-version store and an unparseable line.
- [x] 2.3 Declare `metrics` in `FLAG_OPTIONS`, forward `metrics: options.metrics === true` from `runStatusCommand`, and render the summary through the same function the `metrics` command uses; verify `node dist/cli.js status --metrics` prints the summary and exits with the normal status code.
- [x] 2.4 Delete the unreachable `metrics` branch in `src/cli/commands/status.ts` and the `REVIEWED` phase mapping; verify `npm run typecheck` and `npm run lint` pass with no unused symbol.
- [x] 2.5 Add CLI and unit tests for `status --metrics` (with data, without data, unknown option still exits 2) and update `docs/commands.md`, `docs/troubleshooting.md`, and `docs/schemas.md` for the event version and exclusion counts; verify `npm run docs:check`.

## 3. Explicit phase transition table

- [x] 3.1 Replace the `illegalTransitions` set with `LEGAL_TRANSITIONS: Record<WorkflowPhase, readonly WorkflowPhase[]>`, keeping identity transitions legal and giving `BLOCKED` a documented recovery set; verify `npm run typecheck`.
- [x] 3.2 Derive the table from the `requestPhaseTransition` call sites plus `/hf-clarify`, `/hf-spec`, `/hf-reset`, and re-plan; verify `tests/workflows/phases.test.ts`, `tests/core/workflow/kernel.test.ts`, and every `tests/workflows/commands/*.test.ts` pass unchanged.
- [x] 3.3 Add a table test asserting every one of the 21 phases appears, the six prohibited pairs are absent, and an unlisted pair such as `EMPTY → HANDOFF_READY` is refused with the next legal action named; verify `npx vitest run tests/core/workflow`.
- [x] 3.4 Document the table's shape and the `BLOCKED` recovery set in `docs/architecture.md` and confirm the README transition list still matches; verify `npm run docs:check`.

## 4. Multi-repository wiring

- [x] 4.1 Call `detectWorkspaceStacks` from `runInitCommand` when the manifest registers more than one repository, persist each stack into its manifest entry, and report one repository's detection failure without dropping the others; verify `tests/workflows/init.test.ts` plus a new mixed-stack fixture.
- [x] 4.2 Call `collectWorkspaceGates` from `hf_verify_project` after the gates, write `.hyperflow/workspace-gates.json` in the primary repository, and return `workspaceGates: { path, report } | null` on the verify result; verify a two-repository fixture lists both repositories and a single-repository project returns `null`.
- [x] 4.3 Add `tests/workflows/commands/verify.test.ts` coverage for the roll-up path and evidence attribution, and update `docs/schemas.md` and `docs/commands.md` for `workspace-gates.json`; verify `npm run docs:check`.
- [x] 4.4 Restate the artifact-ownership rule in `docs/architecture.md` as evidence-and-gates-follow-ownership with project-wide artifacts primary; verify the wording matches `openspec/specs/multi-repo/spec.md`.

## 5. Browser end-to-end completion

- [x] 5.1 Add optional `browserFramework` and `browserRepo` to `TestMapSchema` and write them from `withBrowserSlot`; verify an existing map without the fields still parses and a detected framework writes both consistently.
- [x] 5.2 Add `src/plugin/browser-mcp.ts` with a pure `selectBrowserServer(servers, hasBrowserStack)` and a `detectBrowserAutomation(context)` adapter that never mutates the MCP editor; verify with a fake host exposing zero, one, and a disabled server.
- [x] 5.3 Report browser automation status through the session context block and `doctor`, including `BROWSER_SERVER_ABSENT` when a browser stack has no configured server; verify `tests/plugin/plugin.test.ts` and `tests/installer/doctor.test.ts`.
- [x] 5.4 Run a configured browser suite in the repository named by `browserRepo` and attribute the result there; verify a workspace fixture with the browser framework declared under a secondary repository.
- [x] 5.5 Correct the README gate name to `browserE2ePasses` and document the browser server behaviour in `docs/tools.md` and `docs/safety.md`; verify `npm run docs:check` and that the README table lists every evaluated gate.

## 6. Documentation truth enforcement

- [x] 6.1 Add `registryToolNames`, `gateIdsFromSource`, `cliCommandsFromSource`, `cliFlagsFromSource`, and `documentedFlags` to `scripts/docs-check-lib.mjs`; cover each with a unit test using planted drift.
- [x] 6.2 Replace the hardcoded tool count and add gate-identifier and documented-flag checks in `scripts/check-docs.mjs`; verify a planted wrong gate name and a planted unsupported flag both fail, and the clean tree passes.
- [x] 6.3 Hold the command-inventory correction in the `installer-cli` delta (renamed `Package command inventory`, eight commands) and confirm no document states five; the main spec is updated by the archive sync. Verify `openspec validate release-readiness-remediation --strict` and `npm run docs:check`.
- [x] 6.4 Add a check that the README gate table matches `gateIds` and that every documented `command --flag` in the guides is in the parser's flag set; verify the clean tree passes and one planted drift fails.
- [x] 6.5 Update `CHANGELOG.md` and the status notes for the corrected counts and the new release workflow; verify `tests/package/package-metadata.test.ts`.

## 7. Plan-comparison coverage

- [x] 7.1 Exercise the activation-with-confirmation branch of `/hf-replan`: activation without `--approve` leaves the previous plan active, and the flag records the approval and activates the new version; verify `tests/workflows/commands/replan.test.ts`.
- [x] 7.2 Add comparison assertions for changed assumptions, risk delta, spec-coverage delta, task-graph impact, and migration steps against a two-version fixture; verify `tests/tools/comparison.test.ts` covers each requirement.
- [x] 7.3 Correct the README role table so the model identifier matches the preset files (`opencode-go/<model>`), and add a documentation assertion that the README table names the same preset values; verify `npm run docs:check`.

## 8. Typed host registration

- [x] 8.1 Replace `add(skill: never)` and `as never` in `src/plugin/skill-registry.ts` with the host's `SkillEditor` type and a `Skill.Info`-shaped object, keeping one documented cast for the branded fields; verify `npm run typecheck` and `tests/plugin/host-contract.test.ts`.
- [x] 8.2 Extend the fake host in `tests/plugin/host-contract.test.ts` so it satisfies the real `Context` shape rather than `as never`, and assert skills, tools, commands, and both hooks are registered with the expected names.
- [x] 8.3 Record the audited host surface (methods, hook names, experimental `session.wait`) in `docs/plugins.md`; verify the page names the pinned minor and `npm run docs:check` passes.

## 9. Release pipeline and CI matrix

- [x] 9.1 Add `scripts/release-tag-check.mjs` with a pure `tagMatchesVersion(tag, version)` and tests for matching, mismatching, and malformed tags.
- [x] 9.2 Add `.github/workflows/release.yml` triggered on `v*` tags: verify, tag/version check, then `npm publish --provenance` with `id-token: write`; verify the workflow parses and that a mismatch step fails before publish.
- [x] 9.3 Add a Linux/macOS/Windows and Node 20/22 matrix to `.github/workflows/ci.yml` running `npm run verify`, with `HYPERFLOW_REQUIRE_AUDIT=1`; verify the workflow parses and the Linux/Node 20 leg runs locally.
- [x] 9.4 Make the packed-install dependency linking fall back to a copy when `symlink` is unavailable, so the Windows leg can run the gate; verify by forcing symlink failure and observing the copy path report.
- [x] 9.5 Document the release procedure — bump, tag, green gate, publish — in `docs/plugins.md` and the README, stating that publishing is human-initiated; verify `npm run docs:check`.

## 10. Integration verification

- [x] 10.1 Run `npm run verify` and record exit 0 with the test count, release-check total, and docs-check summary.
- [x] 10.2 Run `npm_config_offline=true npm_config_cache=<empty dir> npm run release:check` and record exit 0 with the packed-install check passing in copy or tar mode.
- [x] 10.3 Install the built package into a fresh temporary project, boot `opencode` v2.3.0, and confirm the plugin loads without `LoadError` and the session lists exactly the registry tool set.
- [x] 10.4 Re-run the adversarial deploy battery (22 denied forms, 12 allowed reads) against the built classifier and record the counts.
- [ ] 10.5 Run the CI matrix on the release branch or pull request and record the platform/Node results, including the Windows packed-install outcome. Deferred by decision: pushing is a separate, explicit release step.

## Workflow follow-up

- Commit the change in logical groups with single-quoted messages; do not push unless asked.
- Sync the spec deltas into the main specs and archive the change once the review requirements are met.
- Cut `1.0.0` only after the archived change is green on every platform: bump the manifest, promote the CHANGELOG section, tag, and publish with provenance.
