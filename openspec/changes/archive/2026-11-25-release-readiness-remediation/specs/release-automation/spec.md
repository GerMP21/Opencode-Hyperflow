# Spec Delta

## MODIFIED Requirements

### Requirement: Publish runs the full release gate

A publish SHALL run typecheck, lint, documentation check, phase check, tests, build, and `release:check` before the tarball is produced. A failing step MUST abort the publish. CI SHALL run the same gate, and `prepublishOnly` MUST NOT be a build-only step. The packed-install step MUST prove the packed file set without requiring registry access, and MUST still run the installed CLI and import the installed entry. A tag pushed to the repository SHALL run the same gate and publish with provenance, and MUST NOT publish when the tag does not match the manifest version. Publishing remains a human-initiated action.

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

#### Scenario: Tag runs the gate before publishing

- **WHEN** a release tag is pushed
- **THEN** the workflow runs the full gate, and only a green gate reaches the publish step, which attaches provenance

#### Scenario: Tag and manifest disagree

- **WHEN** the pushed tag does not match the manifest version
- **THEN** the workflow stops before publishing and reports both values

## ADDED Requirements

### Requirement: Production dependencies are audited

The release gate SHALL audit production dependencies and MUST fail on a high or critical advisory in the production tree. An advisory that arrives through an upstream package the project does not control MUST be reported with the package that owns it, so it is not mistaken for a local defect.

#### Scenario: High advisory fails the gate

- **WHEN** a production dependency carries a high or critical advisory
- **THEN** the release gate fails and names the dependency, the advisory, and the fixed version

#### Scenario: Upstream advisory is attributed

- **WHEN** the only advisories arrive through a dependency of the host SDK
- **THEN** the report names that package as the owner and does not attribute it to the project's own code

### Requirement: Release gate runs on each supported platform

The release gate SHALL run on Linux, macOS, and Windows for every supported Node line, because the installer rewrites configuration files and the command classifier inspects platform-specific paths.

#### Scenario: Platform matrix runs the gate

- **WHEN** a pull request targets main
- **THEN** the gate runs on Linux, macOS, and Windows for the supported Node lines, and a failure on one platform fails the check

#### Scenario: Windows-only path handling is exercised

- **WHEN** the installer runs on Windows
- **THEN** the configuration merge and the backup naming checks run there rather than being skipped
