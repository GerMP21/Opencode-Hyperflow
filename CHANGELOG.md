# Changelog

All notable changes to OpenCode HyperFlow are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Status note.** The v1.0 feature set is complete on OpenCode 2. The `1.0.0-rc` release candidate is the first published line from it; the stable `1.0.0` follows the release-branch matrix. The change record is [`openspec/changes/archive/2026-11-24-v1-parity-opencode-2/`](openspec/changes/archive/2026-11-24-v1-parity-opencode-2/).

## [1.0.0-rc] — 2026-11-25

This release candidate carries the v1.0 feature set on OpenCode 2. The published `0.1.0` entry below describes the earlier OpenCode 1 line. Headline items in this release:

### Breaking

- **Ported to OpenCode 2.** The plugin now targets `@opencode/plugin` 2.x and the OpenCode 1 SDK is dropped; v1 plugin implementations do not load on OpenCode 2. The plugin is installed as a directory entry under the `plugins` configuration key.
- **One tool registry instead of 37 wrapper files.** The registry carries 43 entries: the PRD's 36 plus seven declared additions, with arguments declared once and stable result shapes.
- **Commands are registered programmatically.** All 21 `/hf-*` commands check their preconditions in code before the model is engaged, rather than asking the model to behave.
- **`hf_implement_task` is replaced** by three lifecycle tools that enforce red-before-green and a bounded repair count.
- **`hf_write_state` can no longer set the workflow phase.**

### Added

- **The workflow kernel becomes the only writer of the phase.** All 21 phases become reachable; illegal transitions and unmet preconditions are refused, and commands report blockers instead of changing state.
- **All 16 quality gates are evaluated during verification**, with thresholds, maximums, per-gate evidence, and setup-required distinct from failure.
- **Ten approval kinds and phase-scoped permission rules**, with deploy denied in every phase.
- **Completion of the PRD surface:** 16 agents, 21 commands, 37 skills, and 43 tool entries ship with the plugin.
- **v1.0 capabilities:** dependency-aware parallel task execution with isolated copies; browser end-to-end as an optional gated evidence source; multi-repository task graphs; release automation that never deploys; local-only telemetry with a static report; plan comparison with a supersede chain; AST-aware ablation.

### Changed

- **The asset tree is unified.** The never-shipped stub tree is deleted; the shipped tree becomes the single source of truth, and the inventory test now fails when an asset is a stub.
- **The doctor reports measured counts** instead of a floor, and the three missing checks are implemented.
- **The plugin folder is a two-file shim.** `.opencode/plugins/hyperflow/` holds a `package.json` and an `index.js` that re-exports the `opencode-hyperflow` package, so the package is installed as a project dev dependency. Commands, their prompt bodies, and skills are no longer copied into the project, and the seeded `quality-gates.json` lists all 16 gates.
- **Bugfix and refactor gates are enforced by the edit guard.** HyperFlow runs the regression or characterization tests itself and records the result. Production edits stay refused, with the missing precondition named, until a regression test is observed failing or characterization tests pass.
- **The CLI gains `init`, `status` and `export`.**
- **Schema v1** carries gate thresholds and maximums, task repository bindings and plan supersede chains; multi-repository data lives in the separate `.hyperflow/workspace.json` manifest at version 1.
- **Every shipped asset carries version and status metadata**, and the documentation describes the shipped contract rather than a target state.

### Fixed

- **CLI output is no longer cut off when piped.** The CLI sets its exit code and returns instead of forcing the process to exit, which could drop unwritten JSON on macOS.
- **Test, fuzz and ablation commands run on Windows.** `npm` and other `.cmd` shims are resolved from PATH and started with escaped arguments. Before this, every run failed to start, and the red-first check read that as a failing test.
- **Windows paths no longer break ablation, `/hf-reset`, or recorded evidence.** Containment checks accept Windows separators, reset backups get a valid name, and artifact paths are recorded with `/`.
- **`status --metrics` is accepted and prints the telemetry summary**, instead of failing as an unknown option while the documentation promised it.
- **Telemetry records carry an event version**; a newer store is refused rather than misread, and excluded observations are counted by reason.
- **The host SDK is pinned to the audited minor**, and `zod` is raised to 4.6.7 to clear a high-severity advisory.
- **Browser automation is passed through from the host**, never installed, written, or enabled: a configured server is reported, and an absent one is reported instead of invented.
- **Phase transitions are an explicit allowlist**, so a pair that was never legal cannot be reached by omission.
- **Initialisation detects every registered repository's stack**, and verification writes the per-repository gate roll-up into the primary repository.
- **The documentation check validates gate identifiers, CLI flags, and registry tool names**, so a claim the code cannot satisfy fails the build.
- **A tag-triggered release workflow** runs the gate, checks the tag against the manifest, and publishes with provenance; the CI matrix covers Linux, macOS, and Windows on Node 20 and 22.
- **The production dependency audit** fails on a high advisory in a direct dependency and reports upstream advisories with their owning package.
- **A decision recorded after plan approval invalidates it.** The specification approval is unchanged; implementation entry and the plan-approval gate report the missing current approval. A project that has only a historical approval record must re-approve the plan.
- **A failed re-plan restores the predecessor phase** and leaves the successor as an inactive draft, in addition to the approval and status restored earlier.
- **Verification merges gate statuses into `.hyperflow/quality-gates.json`**, preserving configured commands and entries it did not evaluate.
- **CI publishes with lifecycle scripts disabled**, so the full gate runs only in the token-free verify job; local publishes keep the gate.
- **The release tooling re-enters npm only when `npm_execpath` names its CLI**, and **host diagnostics judge the range the package ships** rather than an unrelated project declaration.

## [0.1.0] — 2026-05-21

First published line. The deterministic core, built for the OpenCode 1 SDK.

### Added

- **Artifact repository** — atomic writes, backups, a PID-owned lock with stale takeover, deterministic sequential identifiers, duplicate rejection, and a JSONL audit log.
- **Schema layer** — the 21-phase workflow model, the legal-transition table, and a migration registry that scrubs legacy keys and recovers an unreadable state into `BLOCKED`.
- **Installer and doctor** — idempotent installation, a conflict policy with backups, partial-install rollback, and a diagnostics command.
- **Adapters** — stack detection for TypeScript, Python, Go and Rust, project-convention detection, and dynamic test-library selection.
- **Tool implementations** — PRD ingestion and atomization, planning, task graphs, test mapping, coverage, lint and typecheck gates, fuzzing, ablation, spec and behaviour drift detection, quality scoring, security audit, CI generation, handoff and context compaction.
- **14 of 21 command implementations**, 11 agents, 13 skills, and a headless test suite of 27 files.

### Known gaps — addressed in v1.0

- The package exports no plugin factory, so the registered package exposes zero hooks.
- 20 of the 37 shipped tool wrappers call the real functions with the wrong argument shape or read result fields that do not exist.
- 7 of 21 commands have no implementation.
- The workflow kernel is exercised by one test and called by no command; six phases are unreachable.
- Six of the sixteen quality gates are never produced, and three are decided by file existence.
- Deploy denial is a substring match on a command; nothing asks before file deletion, migration or commit.
- The doctor fabricates asset counts, and the documentation describes a system larger than the one that ships.

The full account of these gaps is in [`docs/history/mvp-v01-retraction.md`](docs/history/mvp-v01-retraction.md), a retraction record.

[Unreleased]: https://github.com/GerMP21/Opencode-Hyperflow/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/GerMP21/Opencode-Hyperflow/releases/tag/v0.1.0
