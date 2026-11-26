# quality-gates Specification

## Purpose

Defines the verification contract: which quality gates are evaluated, how each gate is judged, what evidence is retained, how the aggregate quality report is shaped, and when a project is considered verified and eligible to ship. Quality gates are the mechanism that turns claims about a change into checkable evidence.

## Requirements

### Requirement: Complete gate set
Verification SHALL evaluate all 16 gates: `stackKnown`, `specsAtomic`, `openQuestionsResolved`, `planApproved`, `tasksAtomic`, `testsExist`, `unitTestsPass`, `typecheckPasses`, `lintPasses`, `coverageMinimum`, `bddPasses`, `fuzzSmokePasses`, `ablationSensitive`, `securityReviewPasses`, `specDrift`, and `behaviorDriftForRefactor`.

#### Scenario: Full set in one run
- **WHEN** `/hf-verify` completes
- **THEN** the quality report contains a record for each of the 16 named gates, and none is silently omitted

#### Scenario: Unconfigured optional gate is still recorded
- **WHEN** verification runs in a project with no BDD suite configured
- **THEN** the `bddPasses` gate appears in the report with a non-passing status rather than being absent

#### Scenario: Security review is read-only
- **WHEN** `securityReviewPasses` is evaluated
- **THEN** the review inspects code and artifacts without modifying them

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

### Requirement: Setup-required is not failure
A gate that cannot run because its tooling or configuration is absent SHALL report a setup-required outcome distinct from pass and from fail, MUST name the missing prerequisite, and MUST NOT be counted as passing.

#### Scenario: Missing fuzz tooling
- **WHEN** the fuzz smoke gate is evaluated in an ecosystem where no supported fuzz tool is available
- **THEN** the gate reports setup-required with the missing prerequisite named and is listed separately from failures

#### Scenario: Setup-required gate marked required still blocks
- **WHEN** a gate marked required reports setup-required
- **THEN** the project is not considered verified, shipping is blocked, and the missing prerequisite is given as the reason

### Requirement: Threshold comparison
Verification SHALL compare measured values against gate limits: coverage MUST be parsed from the coverage output and compared with its configured threshold, and a drift gate MUST fail when measured drift exceeds its configured maximum.

#### Scenario: Coverage below threshold
- **WHEN** measured coverage is below the configured minimum
- **THEN** the gate fails, and the measured percentage and the threshold are both recorded in the quality report

#### Scenario: Coverage percentage unparseable
- **WHEN** the coverage command completes but no percentage can be extracted from its output
- **THEN** the gate does not pass, the reason is recorded, and the raw output is preserved as evidence

#### Scenario: Any drift fails a zero-maximum gate
- **WHEN** a drift check finds one or more drifting items while the maximum is zero
- **THEN** the gate fails and the drifting items are named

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

### Requirement: Evidence persisted
Verification SHALL write per-gate evidence to disk under the verification directory and SHALL reference each gate's log from the quality report, so that a later session can reproduce every verdict.

#### Scenario: Log references resolve
- **WHEN** verification completes
- **THEN** every log reference in the quality report points to a file that exists and contains the output of the gate it belongs to

#### Scenario: Failure evidence survives
- **WHEN** a gate fails in one session and the project is inspected in a later session
- **THEN** that gate's evidence is still present and still attributed to that gate

### Requirement: Report content
Verification SHALL write `.hyperflow/quality-report.json` containing the overall status, the per-gate records, the failures, the warnings, the recommendations, and the generation time.

#### Scenario: Failures and warnings distinguished
- **WHEN** a required gate and a non-required gate both fail in the same run
- **THEN** the first appears under failures and the second under warnings, and both remain in the per-gate records

#### Scenario: Report is actionable
- **WHEN** the report includes a failure
- **THEN** it includes a recommendation naming the next action for that failure

### Requirement: Blocking semantics
A verification run SHALL leave the project in VERIFIED and allow shipping only when every required gate passes; otherwise the project MUST NOT reach VERIFIED and shipping MUST be refused.

#### Scenario: Required gate fails
- **WHEN** verification finishes with one or more required gates not passing
- **THEN** the project does not enter VERIFIED, the failing gates are named, and `/hf-ship` refuses to prepare a release

#### Scenario: Non-required gate fails
- **WHEN** the only failing gates are not marked required
- **THEN** the project can reach VERIFIED, the failures are reported as warnings, and shipping is not blocked by them

#### Scenario: Successful verification
- **WHEN** every required gate passes
- **THEN** the project moves to VERIFIED through the workflow kernel and ship readiness can be requested

### Requirement: Gate timing recorded
Each gate record SHALL include the elapsed time the gate took, so that workflow telemetry can aggregate verification duration without re-running any gate.

#### Scenario: Duration is present
- **WHEN** verification completes
- **THEN** every evaluated gate record includes an elapsed duration in a consistent unit

#### Scenario: Telemetry uses recorded durations
- **WHEN** telemetry aggregates a verification run after the fact
- **THEN** it uses the durations recorded in the gate records and re-executes no gate
