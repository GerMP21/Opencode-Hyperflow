# Spec Delta

## MODIFIED Requirements

### Requirement: Commands registered programmatically

All HyperFlow slash commands SHALL be registered with the host at plugin load, each with a stable name, a description, and an owning agent, and MUST NOT require command files to be installed into the project. After preflight passes, the plugin SHALL switch the session to the owning agent before sending the packaged prompt body. A command whose owning agent is missing MUST fail registration rather than run under an arbitrary agent.

#### Scenario: Project has no command files

- **WHEN** the plugin is loaded in a project that contains no installed HyperFlow command files
- **THEN** all 21 `/hf-*` commands are available in the host command surface

#### Scenario: Command prompt source

- **WHEN** a registered command is invoked
- **THEN** its prompt body comes from content packaged with the plugin, not from a file in the user's project

#### Scenario: Command runs as its owning agent

- **WHEN** a command with a declared agent passes preflight
- **THEN** the session is switched to that agent before the prompt body is delivered

#### Scenario: Missing owning agent

- **WHEN** a command's declared agent is not installed
- **THEN** registration fails with the command and the missing agent named

#### Scenario: Worker session names its agent

- **WHEN** `/hf-loop --serial` or `--parallel` opens a child session for a task
- **THEN** the session is created with the implementation agent and the task working directory
