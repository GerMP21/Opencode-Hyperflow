> **Status: 1.0.0-rc — HyperFlow v1.0 release candidate on OpenCode 2.**
> This page describes the behaviour shipped in package version `1.0.0-rc`.
> The **Current shipped state** section at the end states what the package ships today.
> Change record: `openspec/changes/archive/2026-11-24-v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

# Migration and Upgrade Guide

This guide covers the move from HyperFlow's v1 project layout to v2: what the migration does to
`.hyperflow/state.json`, to the artifact tree, to the installed plugin, and to the task graph. It also
states the rollback story and which package version reads which schema version.


## What a migration guarantees

- **The original is preserved.** A migration takes a backup before it rewrites anything; a refused migration leaves the previous file in place.
- **Only a registered migration runs.** The registry is code, not a directory scan. Each record carries `fromVersion`, `toVersion`, a name, an outcome, and diagnostics.
- **Validation is part of the migration.** The migrated state is parsed against the schema before it replaces the old file.
- **A state that cannot be interpreted is not discarded.** It becomes `BLOCKED` with a diagnostic, and the original file is kept.

### The upgrade pipeline

1. Take a backup of `state.json` beside it.
2. Read and parse the file.
3. Apply the registered migrations for its version, in order.
4. Validate the result against the current schema.
5. Write atomically and append `migration.applied` to `.hyperflow/audit.log`.
6. Re-run `doctor` to confirm the installed surface.

### When a state cannot be interpreted

1. The original file is preserved before anything is replaced.
2. The project is placed in phase `BLOCKED` as a new valid state.
3. A diagnostic names the file and the reason, and the block is visible to the next session.
4. No artifact is deleted or silently repaired, and no command advances the phase until the block is cleared.

## The registered migration

The package registers one state migration: a **v1 identity migration**. It:

- keeps the schema at `version: 1`;
- scrubs the legacy `project` keys `testRunners`, `linters`, and `typecheck`;
- recovers an unreadable state into a fresh `BLOCKED` state with a diagnostic.

It does not add a workspace field, gate thresholds, a browser slot, or a task repository. Those are part of schema v1 already, and the separate workspace manifest carries multi-repository data. There is no v1 → v2 state migration in the shipped package.

## Workspace data

Multi-repository data lives in `.hyperflow/workspace.json` at manifest version 1, not in `state.json`:

```json
{
  "version": 1,
  "repositories": [
    { "name": "root", "path": ".", "role": "primary", "stack": null },
    { "name": "api", "path": "services/api", "role": "secondary", "stack": null }
  ]
}
```

The root repository is implicit when the manifest is absent. A task's optional `repo` names one of these entries; a task without one dispatches to the primary repository.

## Artifact tree

The installer writes the full tree: `.hyperflow/` with `prd`, `specs`, `questions`, `decisions`, `plans`, `architecture`, `contracts`, `ci`, `verification`, `telemetry`, `scheduler`, `ablation`, plus `release.md`, `rollback.md`, and `handoff.md`. An upgraded project gains any missing directories and keeps its existing artifacts.

## Plugin and host migration

The current package targets OpenCode 2 and uses a directory entry. This is the part a user performs by hand.

| Aspect | Legacy / OpenCode 1 | Current / OpenCode 2 |
|---|---|---|
| SDK dependency | `@opencode-ai/plugin` 1.x | `@opencode/plugin` 2.x only |
| Plugin identity | no plugin factory exported | stable identity `hyperflow`, reported by doctor |
| Installed form | `.opencode/plugins/hyperflow.js` | `.opencode/plugins/hyperflow/` with a manifest and entry |
| Config key | `plugin` | `plugins` (a legacy `plugin` entry is read and not duplicated) |
| Commands, tools, skills | copied into `.opencode/` | packaged and registered by the plugin; nothing copied |
| Installed files | agents, commands, skills, tools, plugins | agents only |
| Registration count | can be duplicated | exactly one; a second install reports it already present |

Steps:

1. **Add the package as a project dependency.** `npm install --save-dev opencode-hyperflow`. The installed plugin entry re-exports it, so it must resolve from the project.
2. **Run the installer.** `npx opencode-hyperflow install`. It writes the 16 agents, the plugin directory, the `plugins` entry, the model assignments, and the `.hyperflow/` tree.
3. **Remove the copied legacy assets.** Delete `.opencode/commands/`, `.opencode/skills/`, `.opencode/tools/`, and the old `.opencode/plugins/hyperflow.js`. The current install creates none of them.
4. **Handle the legacy key.** If the configuration carried `plugin`, the merge recognises it as the same plugin, records one `plugins` entry, and preserves unrelated keys, comments, and formatting.
5. **Verify.** `npx opencode-hyperflow doctor` reports the identity, counts, registration, and agent posture.

## Rollback

Installer backups follow `<file>.<ISO timestamp>.bak`. Restore one by copying it over the original.

`uninstall` removes the plugin registration, the installed agents, the plugin directory, and the ownership record `.hyperflow/agent-models.json`; it leaves `.hyperflow/` state and the user's artifacts in place. `--remove-backups` deletes the managed backups for the paths the install touched and leaves unrelated `.bak` files alone.

## Compatibility matrix

| Component | Current contract |
|---|---|
| State schema | `version: 1` |
| Workspace manifest | `version: 1` at `.hyperflow/workspace.json` |
| Telemetry, fuzz, scheduler, ablation records | `version: 1` |
| Host | OpenCode 2.x (`@opencode/plugin` 2.x) |
| Node.js | 20 or newer |

## Upgrading an existing project

```bash
npm install --save-dev opencode-hyperflow
npx opencode-hyperflow install
npx opencode-hyperflow doctor
```

A project that already has `.hyperflow/state.json` keeps its phase, approvals, counters, and artifacts. The migration runs on read; the doctor names any check that is still failing.

## Current shipped state

The package is version `1.0.0-rc`. It writes schema v1; multi-repository data is a separate v1 workspace manifest. There is no v1 → v2 state migration.

| Area | Shipped today |
|---|---|
| State schema | `version: 1`; no `workspace` field; gates carry `threshold`/`maximum`; the test map has a browser slot; tasks carry an optional `repo`. |
| Workspace | `.hyperflow/workspace.json` at manifest version 1; the root repository is implicit; one task graph. |
| Migration registry | One registered migration: a v1 identity migration that scrubs legacy project keys and recovers unreadable state into `BLOCKED`. |
| Corrupt state | Recovered into a fresh `BLOCKED` state with a diagnostic; the original file is preserved. |
| Artifact directories | `.hyperflow/` plus prd, specs, questions, decisions, plans, architecture, contracts, ci, verification, telemetry, scheduler, ablation, plus release.md, rollback.md, handoff.md. |
| Verification files | `coverage.json`, `security-review.md`, `fuzz.log` at canonical paths. |
| Task graph | `repo` binds the spec's registered repository or the primary; `dependencies` are written from the plan's `task_dependencies`; `parallelizable` is derived from dependencies plus file overlap. |
| Decision records | `supersedes` is populated on conflict; the earlier decision is marked superseded. |
| Plugin layout | OpenCode 2 directory entry under `plugins`; agents installed, commands and skills packaged. |
| CLI surface | install, uninstall, doctor, init, status, export, metrics, approvals. |
| Host support | OpenCode 2.x only. |

## See also

- [Troubleshooting](troubleshooting.md) — symptom → cause → fix for the v1.0 system, including state recovery
- [Schemas and Data Contracts](schemas.md) — the artifact record shapes this page migrates between
- [Architecture](architecture.md) — where the migration registry sits in the system
- [The HyperFlow Plugin](plugins.md) — plugin registration, the `plugins` key, and what a load registers
