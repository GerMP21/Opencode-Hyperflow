# Design

## Context

See `proposal.md` for motivation and `specs/` for requirements. The constraints that shape the approach:

- `src/core/schemas/transitions.ts` holds a six-entry `illegalTransitions` set; `WorkflowKernel` calls `isLegalPhaseTransition` at lines 67 and 110 and then applies `PHASE_ENTRY` allowlists only for `VERIFIED` and `SHIP_READY`.
- `src/tools/telemetry.ts` reads `.hyperflow/audit.log` by hand, skipping unparseable lines silently, and stamps only the summary with `TELEMETRY_VERSION`.
- `QualityReportSchema` is `.strict()`, so adding a field there would force a schema version bump. `collectWorkspaceGates` already writes its own report through `writeWorkspaceGateReport`; nothing calls it.
- `@opencode/plugin@2.3.2` exposes `context.mcp` with `list()`, `transform(MCPEditor)`, `get`, `set`, `update`, `remove`, and `reload`.
- `src/cli/parse.ts` whitelists flags in `FLAG_OPTIONS`, so an undeclared flag exits 2 before any command runs.
- The test map stores `browser` as a nullable command string and has no framework field.
- `scripts/check-docs.mjs` hardcodes 16 / 21 / 37 / 36 and never reads gate identifiers or CLI flags.

## Goals / Non-Goals

**Goals:**

- Make every reviewed defect fixable without a state-schema bump or a data migration.
- Keep each fix independently testable, so a failing area can be reverted alone.
- Make the release path reproducible from a tag while keeping publishing a human action.

**Non-Goals:**

- Cutting or publishing `1.0.0`. This change makes the cut reproducible; performing it stays manual.
- Re-architecting the telemetry store or the artifact repository.
- Implementing per-repository artifact routing for plans, specs, or state.

## Decisions

### D1. The legal transition table is an explicit predecessor map

Replace the set with `LEGAL_TRANSITIONS: Record<WorkflowPhase, readonly WorkflowPhase[]>`, listing the phases that may enter each target. Identity (`from === to`) stays legal for idempotent re-runs. `BLOCKED` is enterable from every phase and may recover to any checkpoint except `SHIP_READY` and `HANDOFF_READY`, because release must still pass through `VERIFIED → SHIP_READY`.

The table is derived from the actual `requestPhaseTransition` call sites and command preconditions, not from the canonical journey alone; the journey is linear but `/hf-clarify`, `/hf-spec`, `/hf-reset`, and re-runs are branches.

*Alternative rejected:* keep the denylist and soften the spec. The kernel is the single phase authority; a permissive default contradicts that.

*Risk control:* `tests/workflows/phases.test.ts` already walks all 21 phases, and the new table test asserts each phase appears and each unlisted pair is refused. Any missing edge fails the suite instead of surfacing in a user project.

### D2. Browser automation is reported and used, never registered

The plugin must not invent an MCP server (that would violate "must not bundle, download, or install a driver"). It also must not silently enable or rewrite a server the user configured, because that edits user configuration without consent.

The plugin therefore treats "make available" as: when the host exposes `context.mcp` and the project has a browser stack, a configured browser server is used and reported to the model and to `doctor`. When no server is configured, nothing is registered and `doctor` reports `BROWSER_SERVER_ABSENT` with the manual step.

Implementation: a host-free `selectBrowserServer(servers, hasBrowserStack)` decision function plus a `detectBrowserAutomation(context)` adapter in `src/plugin/browser-mcp.ts`; the decision is pure and unit-tested, the adapter is exercised by the fake host.

*Alternative rejected:* `editor.set(...)` to enable a disabled server. It mutates user configuration and cannot be distinguished from the user's intent.

### D3. The browser framework and owning repository are additive test-map fields

`TestMap` gains `browserFramework: string | null` and `browserRepo: string | null` (both optional), written by the test-map command next to `browser`. The repository field is set only when the detected framework is declared under a registered secondary repository. Existing maps parse unchanged, and no `CURRENT_SCHEMA_VERSION` bump is needed because the fields are optional and the schema is not `.strict()` at the consumer boundary.

*Alternative rejected:* replace `browser` with a `{ framework, command }` object. That changes an existing field's type and forces a migration for a cosmetic gain.

### D4. Multi-repo wiring reuses what already exists

- `/hf-init` calls `detectWorkspaceStacks(root)` when a workspace manifest registers more than one repository, and persists each repository's stack into the manifest entry.
- `/hf-verify` calls `collectWorkspaceGates(root)` after the quality gates, receives `{ report, path }`, and returns it as `workspaceGates` on the command result. The report stays out of `QualityReportSchema` (which is `.strict()`), so no schema version changes; `workspace-gates.json` is the aggregate artifact the requirement names.
- A single-repository project returns `workspaceGates: null` and is unchanged.

### D5. Telemetry versions every record and counts exclusions

`AuditEventSchema` gains an optional `version` (`z.number().int().min(1).optional()`), and `appendAuditEvent` always writes the current event version. The reader treats a missing version as version 1 and refuses a newer one, counting it as `unsupported`.

`TelemetrySummary` gains `excluded: { total, byReason: { unattributable, unreadable, unsupported } }`. The reader increments the matching counter where it currently `continue`s. Unsupported events produce no aggregated values.

*Alternative rejected:* a separate versioned store. It would strand existing `.hyperflow/audit.log` history and split the audit trail.

### D6. `status --metrics` reuses the metrics renderer

Add `metrics` to `FLAG_OPTIONS`, forward `metrics: options.metrics === true` from `runStatusCommand`, and call the same summary renderer the `metrics` command uses. Delete the unreachable `metrics` branch in `runStatusCommand`'s options type and the `REVIEWED` mapping in `src/cli/commands/status.ts`.

*Alternative rejected:* remove the documented flag. The spec requires the status command to present the summary; the flag is the documented surface.

### D7. Skill registration is typed at the boundary

`src/plugin/skill-registry.ts` accepts the host's real `SkillEditor` and builds a `Skill.Info`-shaped object. Branded fields (`id`, `name`, `path`) require one documented cast at construction; the remaining shape is checked. The `add(skill: never)` + `as never` pair is removed, so a host field rename fails the build instead of disappearing.

*Alternative rejected:* keep `as never`. It is the only place where host drift is invisible to `tsc`.

### D8. The docs check derives its numbers and identifiers from source

`scripts/docs-check-lib.mjs` gains:
- `registryToolNames(source)` — the `entry("...")` set, used for the total.
- `gateIdsFromSource(source)` — the `gateIds` array, compared against the README gate table and `docs/tools.md`.
- `cliCommandsFromSource(source)` and `cliFlagsFromSource(source)` — `COMMANDS`, `FLAG_OPTIONS`, and `VALUE_OPTIONS`.
- `documentedFlags(markdown)` — backticked `command --flag` occurrences, each checked against the parsed flag set.

Hardcoded `expected: 36` for tools is replaced by the derived count, and `docs/tools.md` must state the derived total rather than a literal that can rot.

### D9. Release workflow is tag-triggered, matrix-qualified, and audit-gated

- `.github/workflows/release.yml` runs on `v*` tags: `verify`, then a version check (`v${package.version}` equals the tag), then `npm publish --provenance` with `id-token: write`.
- `ci.yml` gains a matrix of Linux/macOS/Windows and Node 20/22 running the same `npm run verify`.
- `scripts/audit-production.mjs` reads `npm audit --omit=dev --json` and fails on any high/critical advisory affecting a **direct** production dependency. Transitive advisories are reported with their owning package; a small, explicit allowlist covers advisories that cannot be fixed from this repository, and each entry is asserted to still exist so stale entries fail. Because `npm run verify` must also run offline, the audit step is part of the gate but treats an unreachable registry as a visible `skipped (offline)` result; CI and the tag workflow set `HYPERFLOW_REQUIRE_AUDIT=1`, which turns that skip into a failure.

*Alternative rejected:* `npm audit --audit-level=high` directly. It fails today on `brace-expansion`, `nanoid`, `postcss`, `source-map-js`, and `vite`, which arrive through `@opencode/plugin`, and a permanently red gate gets ignored.

## Risks / Trade-offs

- **The allowlist breaks a legitimate recovery path** → derive it from call sites, keep identity transitions legal, and let `tests/workflows/phases.test.ts` plus the new refusal test fail fast before merge.
- **Windows runners cannot create directory symlinks** → the packed-install materializer must fall back to the copy path when `symlink` fails, and the matrix proves it. If the Windows leg proves unstable, it may run `verify` minus `release:check` and the skip must be visible in the workflow, not silent.
- **Audit allowlist rots** → each entry names package, advisory id, and fixed version; the script fails when an allowlisted advisory is no longer reported.
- **`browserFramework` diverges from `browser`** → the test-map writer sets both in one place, and a test asserts a detected framework writes both fields consistently.
- **A stricter transition table surprises existing projects mid-workflow** → `BLOCKED` keeps a wide recovery set, `/hf-reset` still reaches `INITIALIZED` from every phase, and the refusal names the next legal action.

## Migration Plan

1. Ship the code and specs together; no state-schema bump, no artifact rewrite.
2. Existing `.hyperflow/audit.log` lines without a version read as version 1.
3. Existing test maps without `browserFramework` read as "framework not recorded".
4. Re-run `/hf-init` in a multi-repo project to populate per-repository stacks; `/hf-verify` writes `workspace-gates.json` on the next run.
5. Rollback is a revert: no persisted format requires a reverse migration.

## Open Questions

None. The browser server, artifact ownership, and transition-table scope were resolved during proposing.
