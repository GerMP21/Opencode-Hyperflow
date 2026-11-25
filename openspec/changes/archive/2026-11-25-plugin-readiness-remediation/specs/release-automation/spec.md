# Spec Delta

## MODIFIED Requirements

### Requirement: Publish runs the full release gate

A publish SHALL run typecheck, lint, documentation check, phase check, tests, build, and `release:check` before the tarball is produced. A failing step MUST abort the publish. CI SHALL run the same gate, and `prepublishOnly` MUST NOT be a build-only step. The packed-install step MUST prove the packed file set without requiring registry access, and MUST still run the installed CLI and import the installed entry.

#### Scenario: A failing test blocks publish

- **WHEN** `npm publish` runs while a test fails
- **THEN** the publish aborts before producing a tarball

#### Scenario: CI runs the gate

- **WHEN** a pull request targets main
- **THEN** CI runs the release gate, not only the unit checks

#### Scenario: Gate runs without registry access

- **WHEN** the release gate runs on a machine with no registry access and a cold package cache
- **THEN** the packed-install step still completes, because it materialises the tarball locally instead of installing it from a registry

#### Scenario: Packed file set is loaded

- **WHEN** the packed-install step materialises the tarball into a temporary project
- **THEN** it runs the installed CLI to perform an install and imports the installed plugin entry, and the plugin definition loads
