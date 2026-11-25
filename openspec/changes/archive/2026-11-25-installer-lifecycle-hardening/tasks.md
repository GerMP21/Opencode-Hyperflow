# Tasks

## 1. Backup convention

- [x] 1.1 Replace `isBackupFile` and `removeBackupsFor` with the `backupPathFor` convention; delete the unused `.backup.` helper.
- [x] 1.2 Add tests: created backups are removed, an unrelated `.bak` is kept, the count matches.
- [x] 1.3 Keep `originalPathFromBackup` aligned and tested.

## 2. Uninstall

- [x] 2.1 Back up `opencode.json` before the removal write; refuse if the backup fails.
- [x] 2.2 Remove the `agents` key when it becomes empty; keep other keys.
- [x] 2.3 Document the ownership-record removal and that workflow artifacts remain.
- [x] 2.4 Add tests for the backup, the clean file, and the surviving artifacts.

## 3. Install atomicity

- [x] 3.1 Build a complete install plan before writing; a conflict without `--force` returns with zero writes.
- [x] 3.2 Record created paths and roll them back on a write failure; keep backups.
- [x] 3.3 Report `partial: true` when rollback fails; make doctor flag `PARTIAL_INSTALL`.
- [x] 3.4 Add tests: conflicting install writes nothing; a forced mid-run failure rolls back; a partial state is reported.

## 4. Verification

- [x] 4.1 Run `npm run typecheck`, `npm run lint`, `npm run docs:check`, `npm run build`, `npx vitest run`, and `npm run release:check`; record the exit statuses.
