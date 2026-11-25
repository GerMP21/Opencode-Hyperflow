# Spec Delta

## ADDED Requirements

### Requirement: Publishing uses least privilege

The publish workflow SHALL grant the OIDC token permission only to the publishing job, MUST require the production dependency audit, and MUST NOT expose registry credentials to the verify job.

#### Scenario: Verify job cannot mint a token

- **WHEN** the workflow is inspected
- **THEN** `id-token: write` is scoped to the publish job and the workflow default is read-only contents

#### Scenario: Publish requires the audit

- **WHEN** the publish job runs the release gate
- **THEN** the production audit is required rather than allowed to skip

#### Scenario: Registry credentials stay in the publish job

- **WHEN** the verify job runs
- **THEN** no registry token is present in its environment
