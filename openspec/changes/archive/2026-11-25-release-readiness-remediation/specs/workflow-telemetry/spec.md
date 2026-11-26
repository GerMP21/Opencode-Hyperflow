# Spec Delta

## MODIFIED Requirements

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
