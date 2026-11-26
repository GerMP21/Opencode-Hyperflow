# Spec Delta

## MODIFIED Requirements

### Requirement: Verdicts from authoritative records
Gates that judge process state SHALL be decided from the current authoritative state rather than file presence or history: specification validity from the specification artifacts' required content, open-question resolution from question records, plan approval from the current plan-approval state, and task atomicity from task records. An approval record is history and MUST NOT substitute for a cleared current approval.

#### Scenario: Plan exists but is not approved
- **WHEN** an active plan file exists and the recorded plan approval is absent
- **THEN** `planApproved` fails and the report names the missing approval

#### Scenario: Cleared approval with a historical record
- **WHEN** the current plan approval is false but an earlier approval record remains in the state history
- **THEN** `planApproved` fails and does not report the historical record as current

#### Scenario: Specification is incomplete
- **WHEN** a specification file exists but lacks required content such as acceptance criteria
- **THEN** `specsAtomic` fails and the incomplete specification is named

#### Scenario: Unresolved question blocks the gate
- **WHEN** at least one question is recorded as unresolved
- **THEN** `openQuestionsResolved` fails and lists the unresolved question IDs

#### Scenario: Task content is judged
- **WHEN** the task graph file exists but a task lacks a done condition or dependency information
- **THEN** `tasksAtomic` fails and names the offending task

### Requirement: Gate configuration with required-ness and limits
Each gate record SHALL state whether the gate is required and SHALL carry the threshold or maximum it is judged against when the gate defines one; these values MUST remain user-editable per project. A verification write MUST preserve configured fields it did not evaluate, and MUST NOT remove a gate record from the configuration.

#### Scenario: Limits are recorded
- **WHEN** verification completes
- **THEN** the `coverageMinimum` record carries its required flag and threshold, and the `specDrift` and `behaviorDriftForRefactor` records each carry their maximum

#### Scenario: User tightens a gate
- **WHEN** a user changes a gate's required flag or its threshold or maximum in the gate configuration
- **THEN** the next verification judges that gate by the updated values

#### Scenario: Existing configuration still loads
- **WHEN** a project whose gate configuration predates the threshold and maximum fields is verified
- **THEN** its gates load and are evaluated using the documented defaults for the missing fields

#### Scenario: Configured command survives verification
- **WHEN** a project configures a command on a gate that verification evaluates from recorded state
- **THEN** the write-back keeps that command rather than replacing it with null

#### Scenario: Unevaluated configuration is not removed
- **WHEN** the gate configuration contains an entry verification did not evaluate
- **THEN** that entry remains in the file after verification
