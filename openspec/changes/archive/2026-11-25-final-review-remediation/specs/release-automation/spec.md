# Spec Delta

## ADDED Requirements

### Requirement: Publish does not re-run the release gate with registry credentials

The publish job SHALL NOT execute lifecycle scripts while the registry token and OIDC permission are in its environment. CI SHALL publish with lifecycle scripts disabled and rely on the separate verify job, which runs the full gate on the same commit without registry credentials. A local publish SHALL still run the full gate.

#### Scenario: CI publish skips lifecycle scripts

- **WHEN** the publish job runs on a release tag
- **THEN** it publishes with lifecycle scripts disabled and does not execute the gate a second time under the token

#### Scenario: Verify job is the gate

- **WHEN** the release tag is pushed
- **THEN** the verify job runs the full gate before the publish job starts

#### Scenario: Local publish runs the gate

- **WHEN** a maintainer runs `npm publish` outside CI
- **THEN** the publish lifecycle still runs the full gate before the tarball is produced

### Requirement: Release workflows run with least privilege

The release workflow SHALL default to read-only repository contents, SHALL grant the OIDC token permission only to the publishing job, and MUST NOT expose registry credentials to the verify job.

#### Scenario: Verify job holds no write permission

- **WHEN** the workflow is inspected
- **THEN** the workflow default is `contents: read` and the verify job has neither `id-token: write` nor a registry token

#### Scenario: Publish holds the token

- **WHEN** the publish job runs
- **THEN** `id-token: write` and the registry token are scoped to that job and its publish step

### Requirement: The release tooling identifies npm before re-entering it

The release tooling SHALL re-enter the package manager through the running Node process only when `npm_execpath` names npm's own CLI. Under any other package manager it MUST fall back to the npm binary, and on Windows it MUST use a shell for that fallback because npm is a command shim.

#### Scenario: npm is detected

- **WHEN** `npm_execpath` points at npm's CLI
- **THEN** commands run through `process.execPath` with that CLI and no shell

#### Scenario: Another package manager is detected

- **WHEN** `npm_execpath` points at pnpm or Yarn
- **THEN** the tooling falls back to the npm binary instead of passing npm arguments to that package manager

#### Scenario: Direct node invocation on Windows

- **WHEN** no `npm_execpath` is present and the platform is Windows
- **THEN** the fallback runs npm through a shell so the command shim resolves
