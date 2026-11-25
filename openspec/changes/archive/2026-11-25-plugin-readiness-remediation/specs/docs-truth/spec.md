# Spec Delta

## MODIFIED Requirements

### Requirement: Release history maintained

The repository SHALL maintain a release history that records each shipped version, its date, and the changes it contains, and each release MUST add its entry before the version is published. The entry for the current version MUST describe the shipped contract: a schema version, tool count, or completion claim in it MUST match the code, and an already-shipped version MUST NOT be described in the future tense.

#### Scenario: Current version is recorded

- **WHEN** the release history is read
- **THEN** it contains an entry for the version in the package manifest, with a date and the changes shipped in it

#### Scenario: Unrecorded release blocks publication

- **WHEN** the package version has no matching release-history entry
- **THEN** the release check fails and names the missing version

#### Scenario: Changelog contradicts the shipped schema

- **WHEN** the entry for the current version names a schema version other than the one the code writes
- **THEN** the documentation check fails and names both versions

#### Scenario: Changelog contradicts the shipped tool count

- **WHEN** the entry for the current version states a tool total that differs from the registry
- **THEN** the documentation check fails and names the registry count

#### Scenario: Shipped work is described as future work

- **WHEN** the entry for the current version says its content is planned, will contain, or will be built
- **THEN** the documentation check fails, because the version has already shipped
