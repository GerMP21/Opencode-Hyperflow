# Design

## Context

`backupPathFor` writes `${path}.${ISO-with-colons-replaced}.bak`; `originalPathFromBackup` matches that. Uninstall's `isBackupFile` still matches `.backup.YYYYMMDD-HHMMSS`, and `removeBackupsFor` prefixes `${basename}.backup.`. They never meet. Uninstall calls `writePluginRemoval` → `writeConfig` with no backup and does not remove an empty `agents` key. Install writes sequentially and sets `ok: false` after a conflict. `partial-recovery.ts` records partial installs, but the install path does not use it consistently.

## Goals / Non-Goals

**Goals:**

- One backup convention used by create, remove, and uninstall.
- An uninstall that is recoverable and does not leave empty config objects.
- A conflict install that writes nothing.
- A mid-run failure that leaves a known state.

**Non-Goals:**

- Changing the managed-marker/conflict policy itself.
- Adding a package manager or a transactional filesystem.
- Changing the `opencode.json` merge semantics beyond the cleanup.

## Decisions

### D1: One backup naming module

Use `backupPathFor`/`originalPathFromBackup` everywhere. Replace `isBackupFile` with `isManagedBackup(path)` that matches the same ISO suffix. Delete the unused `.backup.` helper in `asset-reader.ts`. `--remove-backups` lists files that match the convention for the paths the install touched and removes them.

### D2: Back up before uninstall writes config

Call `createBackup(configPath)` before `writePluginRemoval`; if the backup fails, refuse the uninstall rather than write unprotected. Remove the `agents` key when it becomes an empty object; leave other keys.

### D3: Plan before write

Build a complete `InstallPlan` (asset decisions, config merge, model updates, directories) before writing. If any decision is a conflict and `--force` is absent, return `ok: false` with the conflicts and write nothing. This is the atomicity that matters for the common case.

### D4: Roll back created files

Record every path created in this run. On an unexpected write failure, remove those paths in reverse order, keep the backups, and report failure. Do not delete pre-existing files; the plan distinguishes create from overwrite.

### D5: Partial states

If rollback itself fails, write the partial record (`partial-recovery.ts`), return `partial: true` with the paths, and make `doctor` report `PARTIAL_INSTALL`. Never return a bare success.

### D6: Document the ownership record

Uninstall removes `.hyperflow/agent-models.json`; `docs/plugins.md` and `docs/troubleshooting.md` say so. Workflow artifacts remain.

## Risks / Trade-offs

- **Pre-planning duplicates work with the write phase** → it is the only way to guarantee “conflict writes nothing”; the plan is small.
- **Rollback can fail** → the partial record makes it visible; doctor is the check.
- **Backup convention change** → old backups are left alone; only files matching the current convention are removed, which is honest.
