# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Five package commands`
- TO: `### Requirement: Package command inventory`

## MODIFIED Requirements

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
