# Spec Delta

## MODIFIED Requirements

### Requirement: Static report without a service
A readable report SHALL be produced from the summary as a static file that requires no server, no network access, and no external asset to open. The report MUST display the exclusion counts by reason whenever observations were excluded.

#### Scenario: Report opens offline
- **WHEN** the generated report is opened while the machine has no network access
- **THEN** the report renders its metrics, categories, and provenance information completely

#### Scenario: Report matches its summary
- **WHEN** a report is generated
- **THEN** every figure it displays corresponds to a value in the summary it was produced from

#### Scenario: Report shows exclusions
- **WHEN** the summary recorded excluded observations
- **THEN** the report shows the total and the per-reason counts, or states that none were excluded

## ADDED Requirements

### Requirement: Verification records the artifacts it writes

An event recorded for a verification run SHALL name every artifact the run wrote, including its quality gate record and any workspace roll-up, so the audit trail does not omit files the command produced.

#### Scenario: Verification event names its artifacts

- **WHEN** `/hf-verify` writes the quality report, the gate record, and a workspace roll-up
- **THEN** the recorded verification event lists all three paths

#### Scenario: Single-repository verification

- **WHEN** `/hf-verify` runs in a single-repository project
- **THEN** the event lists the artifacts it wrote and does not claim a workspace roll-up that was not written
