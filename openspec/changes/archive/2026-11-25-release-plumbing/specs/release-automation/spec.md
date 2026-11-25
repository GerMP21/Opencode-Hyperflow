# Spec Delta

## ADDED Requirements

### Requirement: Publish runs the full release gate

A publish SHALL run typecheck, lint, documentation check, phase check, tests, build, and `release:check` before the tarball is produced. A failing step MUST abort the publish. CI SHALL run the same gate, and `prepublishOnly` MUST NOT be a build-only step.

#### Scenario: A failing test blocks publish

- **WHEN** `npm publish` runs while a test fails
- **THEN** the publish aborts before producing a tarball

#### Scenario: CI runs the gate

- **WHEN** a pull request targets main
- **THEN** CI runs the release gate, not only the unit checks

### Requirement: Package metadata names the real repository

The manifest's `repository`, `homepage`, and `bugs` URLs SHALL resolve to the project's actual remote. The manifest version SHALL have a matching changelog entry with a date, and the README status MUST agree with that version.

#### Scenario: URLs resolve

- **WHEN** the repository URL is opened
- **THEN** it reaches the project, not a missing repository

#### Scenario: Version has a release entry

- **WHEN** the manifest version is read
- **THEN** the changelog contains an entry for that exact version

#### Scenario: Status agrees

- **WHEN** the README states a release status
- **THEN** it names the same version as the manifest, or marks the next version as unreleased

### Requirement: The published tarball is the runtime surface

The package `files` list SHALL include the compiled output and packaged assets once, not a duplicate source asset tree. The `exports` map MUST resolve every advertised entry to an existing file with a matching type declaration.

#### Scenario: No duplicate assets

- **WHEN** the tarball contents are listed
- **THEN** the agent, command, and skill assets appear once, under `dist/assets`

#### Scenario: Export resolves

- **WHEN** a consumer imports an advertised subpath
- **THEN** the runtime file and its `.d.ts` exist at the mapped paths
