# Spec Delta

## ADDED Requirements

### Requirement: Command-running tools accept only configured commands

A HyperFlow tool that runs a command SHALL accept a named test kind or a command that matches the project's test map or an approved quality-gate command. It MUST NOT execute an arbitrary command string. A command outside that set MUST be refused with the accepted commands named.

#### Scenario: Configured test command runs

- **WHEN** `hf_run_tests` is called with the unit test kind and the test map configures a unit command
- **THEN** the configured command runs and its result is returned

#### Scenario: Arbitrary command is refused

- **WHEN** `hf_run_tests` is called with `docker compose up -d`
- **THEN** the tool refuses the command and does not execute it

#### Scenario: Unknown kind is refused

- **WHEN** a command-running tool is called with a kind the test map does not configure
- **THEN** the call is refused and the configured kinds are listed
