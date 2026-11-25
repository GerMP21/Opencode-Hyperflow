# Spec Delta

## ADDED Requirements

### Requirement: Backup cleanup matches created backups

The installer and uninstaller SHALL use one backup naming convention, `<file>.<ISO timestamp>.bak`. Removing backups SHALL delete exactly the files that convention created and MUST NOT delete unrelated files.

#### Scenario: Uninstall removes its backups

- **WHEN** the installer created backup files and uninstall runs with `--remove-backups`
- **THEN** those backup files are removed and the reported count matches the number removed

#### Scenario: Unrelated files are untouched

- **WHEN** a file merely ends in `.bak` but does not match the convention
- **THEN** it is left in place

### Requirement: Uninstall backs up configuration and leaves a clean file

Uninstall SHALL back up `opencode.json` before editing it, SHALL remove the HyperFlow plugin registration and agent model entries, and MUST NOT leave an empty `agents` object behind. It SHALL leave the `.hyperflow/` workflow artifacts in place except for the ownership record, whose removal SHALL be documented.

#### Scenario: Configuration is recoverable

- **WHEN** uninstall edits `opencode.json`
- **THEN** a backup exists and the resulting file contains no empty `agents` object

#### Scenario: Workflow artifacts survive

- **WHEN** uninstall completes
- **THEN** `.hyperflow/state.json` and the user's artifacts remain, and only the ownership record is removed

### Requirement: A conflicting install is atomic or explicitly partial

The installer SHALL plan every write before performing any. When an asset conflicts and `--force` is absent, it MUST return without writing configuration, models, or agents. If a write fails after the plan starts, it SHALL roll back the files created in that run. A state that cannot be rolled back MUST be reported as partial with the written paths, and `doctor` MUST flag it.

#### Scenario: Conflict writes nothing

- **WHEN** a user-modified agent conflicts and `--force` is absent
- **THEN** no configuration, model, or agent file is written

#### Scenario: Mid-run failure rolls back

- **WHEN** a write fails after earlier files were created
- **THEN** the created files are removed, the backups remain, and the install reports failure

#### Scenario: Partial state is visible

- **WHEN** a partial state cannot be rolled back
- **THEN** the result reports `partial: true` with the paths and doctor reports `PARTIAL_INSTALL`
