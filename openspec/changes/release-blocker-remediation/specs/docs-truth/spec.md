# Spec Delta

## MODIFIED Requirements

### Requirement: Documented behavior matches shipped behavior
Documentation SHALL attribute each command to the agent that actually serves it and SHALL describe only behavior the implementation provides, including supported integrations, release-notes sources, and the phases from which a command may be invoked.

#### Scenario: Ship command ownership
- **WHEN** the command reference describes the ship command
- **THEN** it names the release-guardian agent as the owner rather than the reviewer agent

#### Scenario: Unsupported integration removed
- **WHEN** a document advertises a CI provider or a release-notes source the implementation does not support
- **THEN** that claim is removed or marked unsupported rather than presented as available

#### Scenario: Entry phases match the transition table

- **WHEN** the command reference states the phases a command may enter from
- **THEN** every stated phase is accepted by the transition table, and a phase the table accepts is not presented as refused
