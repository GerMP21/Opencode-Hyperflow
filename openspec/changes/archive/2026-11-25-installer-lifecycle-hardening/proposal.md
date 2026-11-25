# Proposal

## Why

Uninstall and reinstall leave the project in states the docs do not describe. `--remove-backups` looks for `*.backup.YYYYMMDD-HHMMSS` (`src/installer/uninstall.ts:192-194`) while `createBackup` writes `<file>.<ISO>.bak` (`src/core/artifacts/backup.ts:8-9`), so the flag removes nothing. Uninstall rewrites `opencode.json` without a backup and leaves `{ "agents": {} }`; it deletes `.hyperflow/agent-models.json` without saying so. An install that hits a user-owned agent returns `ok: false` only after writing the config, models, and the other agents, leaving a partial installation that looks like a failure but is half applied.

## What Changes

- Unify the backup format on `<file>.<ISO>.bak` and make `--remove-backups` delete exactly the backups the installer created.
- Back up `opencode.json` before uninstall edits it; remove an `agents` object left empty; document the ownership-record removal.
- Plan the whole install before writing: if any asset conflicts and `--force` is absent, return before writing anything. If a write fails after the plan starts, roll back the files created in this run (originals are already backed up).
- When a deliberate partial state is unavoidable, report `partial: true` with the written paths, and make `doctor` flag it.
- Add tests for backup cleanup, a clean uninstall, a conflicting install that writes nothing, and a rollback after a mid-run failure.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `installer-cli`: uninstall backs up configuration and leaves a clean file; backup cleanup matches created backups; a conflicting install is atomic or explicitly partial.

## Impact

- `src/installer/install.ts`, `uninstall.ts`, `config-merge.ts`, `partial-recovery.ts`
- `src/core/artifacts/backup.ts`, `src/installer/asset-reader.ts`
- `src/cli.ts` (`--remove-backups`, `--force`)
- Tests: installer, uninstall, doctor, release check
- `docs/plugins.md`, `docs/troubleshooting.md`
