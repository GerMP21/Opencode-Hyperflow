# installer-cli Specification

## Purpose

Defines the package's command-line surface and the installation contract: which commands exist, what they write, how they treat an existing project, and what the doctor is allowed to report. It is the contract that makes an installed HyperFlow project match the PRD's file structure exactly.

## Requirements

### Requirement: Package command inventory

The package's command-line entry point SHALL expose every command it ships — install, uninstall, doctor, init, status, export, metrics, and approvals — and each MUST be reachable from the published package, listed in help output, and exit non-zero when it fails. The documented inventory MUST match the commands the parser accepts.

#### Scenario: Every command is invocable

- **WHEN** the installed package's help output is read
- **THEN** install, uninstall, doctor, init, status, export, metrics, and approvals are each listed with their supported options

#### Scenario: Unknown command

- **WHEN** the entry point is invoked with a command name outside the shipped set
- **THEN** it reports the unknown command, lists the available commands, and exits non-zero

#### Scenario: Documented inventory matches the parser

- **WHEN** a document states how many package commands exist, or names them
- **THEN** the count and the names equal the commands the parser accepts

### Requirement: Idempotent installation
Repeating installation in an unchanged project SHALL leave the project byte-identical. The installer MUST NOT overwrite an existing file the user has modified unless it first writes a backup or the user explicitly passes force, and it SHALL report each skipped, backed-up, or overwritten path.

#### Scenario: Second install changes nothing
- **WHEN** install runs twice with no project changes between runs
- **THEN** the second run writes no file, reports nothing newly created, and the project tree is unchanged

#### Scenario: User-modified file preserved
- **WHEN** install runs without force over an agent file the user has edited
- **THEN** the file is left as the user wrote it and the run reports the path, the skip, and the backup location if one was made

#### Scenario: Force overwrites with backup
- **WHEN** install runs with force over a user-modified file
- **THEN** the file is replaced and a backup of the previous contents is retained and reported

### Requirement: Safe configuration merge
Configuration merging MUST preserve unrelated keys, formatting, comments, and existing plugin entries in the project configuration. The installer MUST NOT re-serialize the file in a way that discards comments, and MUST NOT leave a duplicate registration of the same plugin.

#### Scenario: Comments and custom keys survive
- **WHEN** install merges into a configuration file that contains comments and unrelated settings
- **THEN** the comments and unrelated settings remain, and only the plugin registration is added or updated

#### Scenario: No duplicate registration
- **WHEN** install runs on a project whose configuration already registers HyperFlow
- **THEN** exactly one registration remains and the run reports that it was already present

### Requirement: Host-correct plugin registration
The installer SHALL register the installed plugin under the configuration key and path form the targeted host version requires, using a directory path under `plugins` for OpenCode 2. A project that still uses the legacy singular key MUST be read without producing a state where both keys are present.

#### Scenario: OpenCode 2 registration
- **WHEN** install targets an OpenCode 2 project
- **THEN** the configuration contains a `plugins` entry whose value is the plugin directory, and the plugin loads from that directory

#### Scenario: Legacy key project
- **WHEN** install runs on a project whose configuration uses the legacy singular key
- **THEN** the existing registration is recognised, the entry is carried over to the current key, and the legacy key is not left alongside it

### Requirement: Installed artifact set and tree
Installation SHALL write the agent definitions and the HyperFlow state tree the PRD specifies, including the architecture, contracts, ci, and verification locations plus quality and release artifacts. Command, tool, and skill assets MUST be provided by the registered plugin rather than copied into the project.

#### Scenario: Fresh install produces the PRD tree
- **WHEN** install runs in a repository with no HyperFlow files
- **THEN** the agent files and the `.hyperflow/` tree exist with the directories and seed artifacts the PRD requires, including the verification and release artifact locations

#### Scenario: Assets are not duplicated on disk
- **WHEN** a fresh install completes
- **THEN** no command, tool, or skill asset files are copied into the project, because the plugin registers those itself

### Requirement: Doctor reports measured counts
The doctor SHALL report counts measured from the files actually present in the project. It MUST NOT substitute a minimum, floor, or expected value for a measurement, and a measured count of zero MUST be reported as zero.

#### Scenario: Installed agent count is truthful
- **WHEN** doctor runs on a project where eleven agents are installed
- **THEN** it reports eleven agents, not a higher expected minimum

#### Scenario: Missing assets report zero
- **WHEN** doctor runs on a project where no tools are present
- **THEN** it reports zero tools rather than the number a full install would contain

### Requirement: Doctor covers every check
The doctor SHALL perform each check the PRD lists, including reading plugin registration from the project configuration and running the configured test and lint commands. A check that is not implemented MUST be reported explicitly as not implemented and MUST NOT be reported as passing.

#### Scenario: Plugin registration is read from config
- **WHEN** the project configuration does not register the plugin
- **THEN** the doctor fails a plugin-registration check by reading the actual configuration, and names the file and the expected registration

#### Scenario: Configured commands are executed
- **WHEN** the project configures a lint command that fails
- **THEN** the doctor runs it, reports the failure with its output, and does not report the check as passing

#### Scenario: Unimplemented check is disclosed
- **WHEN** a PRD check has no implementation
- **THEN** the doctor output marks it as not implemented rather than as a pass

### Requirement: Doctor is read-only
The doctor MUST NOT create, modify, or delete any file in the project it inspects, including state, logs, caches, and configuration.

#### Scenario: Inspection leaves the project untouched
- **WHEN** doctor runs against a project whose file contents are recorded beforehand
- **THEN** every recorded file is unchanged afterwards and no new file exists in the project

### Requirement: Dry run writes nothing

A dry run SHALL report every path that would be created, overwritten, skipped, or backed up, and MUST write nothing. The reported plan MUST match what a real run with the same options then does. When the real run would refuse, the dry run MUST report that refusal as a warning and MUST NOT present the plan as executable.

#### Scenario: Dry run on a clean project

- **WHEN** install runs in dry-run mode against a repository with no HyperFlow files
- **THEN** it lists the files and directories it would write and the repository still contains none of them

#### Scenario: Plan matches execution

- **WHEN** a dry run is followed by a real run with identical options
- **THEN** the set of paths written, skipped, and backed up equals the set the dry run reported

#### Scenario: Unresolved package in a dry run

- **WHEN** a dry run runs in a project where the plugin directory cannot resolve `opencode-hyperflow`
- **THEN** it reports the unresolved package as a warning, states that a real run would fail, writes nothing, and does not report the plan as executable

### Requirement: Project initialization
The init command SHALL create the HyperFlow state file, atomic artifact folders, and default quality gates, detect the stack and conventions when code exists, and ask for the main stack when none is detectable. It MUST be idempotent and MUST NOT overwrite existing HyperFlow artifacts without approval.

#### Scenario: Initialize an existing codebase
- **WHEN** init runs in a repository with detectable code
- **THEN** state, quality gates, and artifact folders are created and the detected stack and conventions are reported

#### Scenario: Unidentifiable stack
- **WHEN** init runs where no stack can be identified
- **THEN** it asks for the main stack and records the stack as unknown until an answer is given

#### Scenario: Init twice
- **WHEN** init runs twice in a row
- **THEN** the second run leaves existing artifacts and state untouched and reports that initialization already completed

### Requirement: Status reporting

The status command SHALL report the current phase, the active plan and current task, outstanding blockers, and installation health, and MUST exit non-zero when the project cannot proceed. It SHALL accept a documented flag that adds the local telemetry summary, and an unknown option MUST be refused rather than ignored.

#### Scenario: Blocked project status

- **WHEN** status runs on a project in the blocked phase
- **THEN** it names the blocking reasons and the next legal action, and exits non-zero

#### Scenario: Uninstalled project status

- **WHEN** status runs in a repository where HyperFlow is not installed
- **THEN** it reports the missing installation and the install command to run, and exits non-zero

#### Scenario: Summary flag is part of status

- **WHEN** status runs with the documented summary flag
- **THEN** the telemetry summary is included in the text output and the command exits with its normal status code

### Requirement: Artifact export
The export command SHALL produce a portable bundle of the workflow artifacts — state, specs, plans, tasks, quality reports, and handoff — without modifying the project, and MUST fail clearly when a required artifact is missing.

#### Scenario: Export a project
- **WHEN** export runs on a project with complete artifacts
- **THEN** a bundle containing those artifacts is written to the requested destination and the project tree is unchanged

#### Scenario: Export with missing artifacts
- **WHEN** export runs on a project with no state file
- **THEN** it names the missing artifact, writes no partial bundle, and exits non-zero

### Requirement: Backup cleanup matches created backups

The installer and uninstaller SHALL use one backup naming convention, `<file>.<ISO timestamp>.bak`. Removing backups SHALL delete exactly the files that convention created and MUST NOT delete unrelated files.

#### Scenario: Uninstall removes its backups

- **WHEN** the installer created backup files and uninstall runs with `--remove-backups`
- **THEN** those backup files are removed and the reported count matches the number removed

#### Scenario: Unrelated files are untouched

- **WHEN** a file merely ends in `.bak` but does not match the convention
- **THEN** it is left in place

### Requirement: Uninstall backs up configuration and leaves a clean file

Uninstall SHALL back up `opencode.json` before any edit to it, SHALL remove the HyperFlow plugin registration and agent model entries, and MUST NOT leave an empty `agents` object behind. It SHALL leave the `.hyperflow/` workflow artifacts in place except for the ownership record, whose removal SHALL be documented.

#### Scenario: Configuration is recoverable

- **WHEN** uninstall edits `opencode.json`
- **THEN** a backup exists and the resulting file contains no empty `agents` object

#### Scenario: Workflow artifacts survive

- **WHEN** uninstall completes
- **THEN** `.hyperflow/state.json` and the user's artifacts remain, and only the ownership record is removed

#### Scenario: Only the model entries remain

- **WHEN** the plugin registration was already removed by hand but the ownership record still names agent models
- **THEN** uninstall backs up the configuration before removing those entries and the empty `agents` object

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

### Requirement: A completed install produces a loadable plugin

The installer SHALL verify that the plugin directory it registers can resolve the `opencode-hyperflow` package from its own location. When it cannot, the install MUST fail with a blocker that names the exact package command to run, and MUST NOT report success or leave a registration the host cannot load. An explicit opt-in MAY write the registration while reporting the unresolved package as a warning; it MUST NOT report the plugin as loadable, and `doctor` MUST still fail until the package resolves.

#### Scenario: Package is present

- **WHEN** `opencode-hyperflow` resolves from the installed plugin directory
- **THEN** the install completes and the plugin entry imports successfully

#### Scenario: Package is absent

- **WHEN** the package does not resolve from the installed plugin directory and the opt-in is not supplied
- **THEN** the install exits non-zero, names `npm install --save-dev opencode-hyperflow`, and reports no successful install

#### Scenario: Opt-in writes a warned registration

- **WHEN** the package does not resolve and the opt-in is supplied
- **THEN** the install writes the registration, reports the unresolved package as a warning, exits successfully, and `doctor` fails on the unresolvable package until it is added

#### Scenario: Opt-in does not claim the plugin loads

- **WHEN** the opt-in install succeeds
- **THEN** its output does not claim the plugin is loadable, and the warning names the missing dependency

### Requirement: Doctor fails on an unresolvable plugin package

`doctor` SHALL report an unresolvable plugin package as a failure, because the host cannot load the plugin. It MUST NOT exit success while the registered entry cannot import its implementation.

#### Scenario: Unresolved package is a failure

- **WHEN** the plugin directory exists but `opencode-hyperflow` does not resolve from it
- **THEN** `PLUGIN_PACKAGE_UNRESOLVED` is a failing check and the doctor exit code is non-zero

#### Scenario: Resolved package passes

- **WHEN** the package resolves from the plugin directory
- **THEN** the check passes and the doctor can return success when no other check fails
