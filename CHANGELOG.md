# Changelog

All notable changes to OpenCode HyperFlow are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Status note.** The released history below is short because the project has had one published line. The v1.0 release is planned and tracked in [`openspec/changes/archive/2026-11-24-v1-parity-opencode-2/`](openspec/changes/archive/2026-11-24-v1-parity-opencode-2/) — its proposal, design, 17 capability specs and 80 tasks are the authoritative record of what v1.0 will contain and in what order it will be built.

## [Unreleased] — v1.0.0

The v1.0 release is defined by the change plan in [`openspec/changes/archive/2026-11-24-v1-parity-opencode-2/`](openspec/changes/archive/2026-11-24-v1-parity-opencode-2/). Its headline items:

### Breaking

- **Ported to OpenCode 2.** The plugin now targets `@opencode/plugin` 2.x and the OpenCode 1 SDK is dropped; v1 plugin implementations do not load on OpenCode 2. The plugin is installed as a directory entry under the `plugins` configuration key.
- **One tool registry instead of 37 wrapper files.** The 36 tools are registry entries with arguments declared once and stable result shapes.
- **Commands are registered programmatically.** All 21 `/hf-*` commands check their preconditions in code before the model is engaged, rather than asking the model to behave.
- **`hf_implement_task` is replaced** by three lifecycle tools that enforce red-before-green and a bounded repair count.
- **`hf_write_state` can no longer set the workflow phase.**

### Added

- **The workflow kernel becomes the only writer of the phase.** All 21 phases become reachable; illegal transitions and unmet preconditions are refused, and commands report blockers instead of changing state.
- **All 16 quality gates are evaluated during verification**, with thresholds, maximums, per-gate evidence, and setup-required distinct from failure.
- **Ten approval kinds and phase-scoped permission rules**, with deploy denied in every phase.
- **Completion of the PRD surface:** 5 agents, 21 skills, 7 command implementations, and 3 tools that had no implementation.
- **v1.0 capabilities:** dependency-aware parallel task execution with isolated copies; browser end-to-end as an optional gated evidence source; multi-repository task graphs; release automation that never deploys; local-only telemetry with a static report; plan comparison with a supersede chain; AST-aware ablation.

### Changed

- **The asset tree is unified.** The never-shipped stub tree is deleted; the shipped tree becomes the single source of truth, and the inventory test now fails when an asset is a stub.
- **The doctor reports measured counts** instead of a floor, and the three missing checks are implemented.
- **The plugin folder is a two-file shim.** `.opencode/plugins/hyperflow/` holds a `package.json` and an `index.js` that re-exports the `opencode-hyperflow` package, so the package is installed as a project dev dependency. Commands, their prompt bodies, and skills are no longer copied into the project, and the seeded `quality-gates.json` lists all 16 gates.
- **Bugfix and refactor gates are enforced by the edit guard.** HyperFlow runs the regression or characterization tests itself and records the result. Production edits stay refused, with the missing precondition named, until a regression test is observed failing or characterization tests pass.
- **The CLI gains `init`, `status` and `export`.**
- **State schema v2** adds the multi-repository workspace manifest, gate thresholds and maximums, task repository bindings and real dependencies, and plan supersede chains.
- **Every shipped asset carries version and status metadata**, and the documentation set states the target state and the shipped state separately on every page.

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
