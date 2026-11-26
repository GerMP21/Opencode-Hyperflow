# workflow-telemetry Specification

## Purpose

Defines local-only workflow measurement: which events are captured as a project moves through the workflow, how they are aggregated into speed, quality, token-efficiency, and adoption answers, and how that summary is reported without any server, upload, or data leaving the project.

## Requirements

### Requirement: Events are captured append-only
Workflow events SHALL be captured during normal operation and appended to a store inside the project directory. Ordinary operation MUST NOT rewrite or truncate already appended events, and an interrupted write MUST NOT corrupt events recorded before it.

#### Scenario: Event recorded in normal operation
- **WHEN** a workflow action completes during ordinary use
- **THEN** an event describing it is appended to the project's telemetry store with a timestamp

#### Scenario: Interrupted write preserves history
- **WHEN** the process stops while an event is being appended
- **THEN** all previously appended events remain readable and the incomplete record is identifiable

### Requirement: Named telemetry metrics are measured
Captured events MUST cover the metrics the PRD names, including phase duration, artifact counts for PRD sections, specs, questions, decisions, plan versions, and tasks, repair loops per task, tests generated and passed, coverage, fuzz failures, ablation sensitivity, approximate tokens per phase, human approvals, and adoption measures such as commands used, drop-off phase, and override frequency. Any metric that cannot be measured MUST be reported as unavailable rather than estimated.

#### Scenario: Named metric is derived from events
- **WHEN** a summary is produced for a project with recorded workflow events
- **THEN** each named metric that the events support is reported with a value derived from those events

#### Scenario: Unmeasurable metric is declared
- **WHEN** the events cannot determine a named metric
- **THEN** the summary reports that metric as unavailable and does not substitute a computed guess

### Requirement: Project-level aggregated summary
The system SHALL aggregate captured events into a project-level summary that answers the PRD's four measurement questions, covering speed, quality, token efficiency, and adoption with the measures each question names.

#### Scenario: Summary covers all four questions
- **WHEN** a summary is produced
- **THEN** it reports speed measures including time between phases and time per task, quality measures including test pass rate and drift findings, token measures including approximate tokens per phase, and adoption measures including commands used and drop-off phase

#### Scenario: Empty history is not fabricated
- **WHEN** a summary is produced for a project with no captured events
- **THEN** it reports the absence of data rather than zero-valued or invented measurements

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

### Requirement: Data stays inside the project
No workflow data SHALL leave the project directory: capture, aggregation, and reporting MUST NOT transmit data to a network endpoint or hosted service, and project state MUST NOT be stored outside the repository by default.

#### Scenario: No outbound transmission
- **WHEN** telemetry capture, aggregation, and report generation run
- **THEN** no network request is made and no data is uploaded

#### Scenario: Sharing is an explicit user action
- **WHEN** a user wants telemetry data outside the project
- **THEN** the data leaves only by an explicit user copy of the project files, never by an automatic export

### Requirement: Unattributed metrics are excluded

A metric that cannot be attributed to a recorded project event MUST be excluded from aggregation rather than estimated, and each exclusion MUST be visible in the summary. The summary MUST report the number of excluded observations and the reason category for each exclusion.

#### Scenario: Unattributable event is skipped

- **WHEN** an observation cannot be tied to a phase, task, or command in the recorded events
- **THEN** it is excluded from the aggregated values and counted as an exclusion

#### Scenario: Exclusion count is reported

- **WHEN** the summary is produced and exclusions occurred
- **THEN** the summary reports how many observations were excluded and why

#### Scenario: Excluded observation names its reason

- **WHEN** a recorded line cannot be parsed, or its event kind is not one the summary consumes
- **THEN** it is counted under a named reason category, and the count is reported even when every metric remains available

### Requirement: Status presents the summary

The status command SHALL present the aggregated metric summary in text form, so the current measurements are readable without opening the generated report. The command-line status command SHALL accept a flag that prints the summary, and that flag MUST be accepted rather than reported as an unknown option.

#### Scenario: Status shows metric values

- **WHEN** status is requested for a project with recorded events
- **THEN** the output lists the metric names and their aggregated values or unavailable markers

#### Scenario: Status with no data is explicit

- **WHEN** status is requested for a project with no telemetry events
- **THEN** the output states that no telemetry has been captured and does not print zeroed metrics

#### Scenario: Summary flag is accepted

- **WHEN** the status command is invoked with the documented summary flag
- **THEN** the summary is printed and the invocation exits successfully, instead of failing as an unknown option

#### Scenario: Standalone summary agrees with status

- **WHEN** the standalone summary command and the status summary flag both run against the same store
- **THEN** both report the same metric values and the same exclusion counts

### Requirement: Versioned event and summary formats

The event and summary formats SHALL each carry a schema version, and a reader MUST detect an unsupported version and report it rather than misreading the data. Every recorded event SHALL carry the event schema version it was written under.

#### Scenario: Supported version is read

- **WHEN** the reader opens a store whose version it supports
- **THEN** the events are aggregated and the version used is recorded in the summary

#### Scenario: Future version is refused

- **WHEN** the reader encounters a store written under a version it does not support
- **THEN** it reports the incompatibility and produces no aggregated summary from that store

#### Scenario: Event carries its own version

- **WHEN** an event is appended to the store
- **THEN** the record carries the event schema version, so a reader can detect a mixed or newer store without relying on the summary file

### Requirement: Verification records the artifacts it writes

An event recorded for a verification run SHALL name every artifact the run wrote, including its quality gate record and any workspace roll-up, so the audit trail does not omit files the command produced.

#### Scenario: Verification event names its artifacts

- **WHEN** `/hf-verify` writes the quality report, the gate record, and a workspace roll-up
- **THEN** the recorded verification event lists all three paths

#### Scenario: Single-repository verification

- **WHEN** `/hf-verify` runs in a single-repository project
- **THEN** the event lists the artifacts it wrote and does not claim a workspace roll-up that was not written
