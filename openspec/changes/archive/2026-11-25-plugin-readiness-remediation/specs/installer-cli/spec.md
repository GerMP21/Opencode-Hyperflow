# Spec Delta

## MODIFIED Requirements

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
