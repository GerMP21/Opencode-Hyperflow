# change-workflows Specification

## Purpose

Defines the two change-type workflows, bugfix and refactor, as evidence-gated sequences: a bugfix cannot touch production code before a regression test demonstrably fails, and a refactor cannot touch production code before characterization tests demonstrate the behavior that must be preserved.

## ADDED Requirements

### Requirement: Regression test precedes any fix
The bugfix workflow SHALL create a regression test that reproduces the reported bug and SHALL observe that test fail against unmodified code before any edit to production code is permitted. The observed failure MUST be recorded against the bug's identifier.

#### Scenario: Test does not reproduce the bug
- **WHEN** the regression test passes against unmodified code
- **THEN** the workflow withholds edit permission and reports that the reported behavior was not reproduced

#### Scenario: Reproduced failure permits the fix
- **WHEN** the regression test fails against unmodified code
- **THEN** the failure is recorded and the fix task becomes editable

### Requirement: Bug artifact traceability
A bugfix SHALL be captured as its own spec artifact with a stable bug-spec identifier, and that identifier MUST appear in the regression test and on the fix task so the link can be checked from spec to test and from test back to spec.

#### Scenario: Untraceable test rejected
- **WHEN** a regression test omits the bug-spec identifier
- **THEN** the workflow refuses to accept it as the reproduction for that bug and reports the missing link

#### Scenario: Traceability is inspectable
- **WHEN** project status is requested after the fix task is created
- **THEN** the bug spec, its regression test, and the fix task are reported as linked to the same identifier

### Requirement: Characterization gate before refactor edits
The refactor workflow SHALL assess the target's existing tests for sufficiency and SHALL NOT permit any edit to production code until characterization tests exist and are judged sufficient to capture current intended behavior.

#### Scenario: Insufficient coverage blocks the refactor
- **WHEN** existing tests are judged insufficient to capture the target's current behavior
- **THEN** the workflow withholds edit permission and requires characterization tests before any production edit

#### Scenario: Existing tests confirmed sufficient
- **WHEN** existing tests are judged sufficient
- **THEN** the confirmation is recorded and production edits are permitted without generating new characterization tests

### Requirement: Behavior drift evidence
A refactor run SHALL produce behavior-drift evidence as its outcome, recording the behaviors compared, the expectation of zero drift, and every observed change with the evidence that revealed it.

#### Scenario: No drift observed
- **WHEN** the refactor completes and all compared behaviors are unchanged
- **THEN** the drift evidence reports zero drift and names the tests and checks that established it

#### Scenario: Drift observed
- **WHEN** a compared behavior differs after the refactor
- **THEN** the drift evidence reports a non-zero drift count and identifies each changed behavior

### Requirement: Approved behavior change is explicit
An intended behavior change during a refactor MUST require explicit human approval recorded before the change is permitted, and the approval MUST identify the changed behavior and remain attached to that run's drift evidence.

#### Scenario: Unapproved drift blocks completion
- **WHEN** a refactor produces behavior drift that no approval covers
- **THEN** the workflow refuses to complete and reports the unapproved behaviors

#### Scenario: Approval covers the change
- **WHEN** an approval naming the changed behavior is recorded
- **THEN** the drift is reported as approved rather than as zero, and the run is permitted to complete

### Requirement: Bounded repair within the task lifecycle
Both workflows SHALL run through the task lifecycle, beginning a task, recording each attempt, and completing it, and MUST stop after three failed repair attempts by marking the task blocked with a compressed failure summary.

#### Scenario: Repair budget exhausted
- **WHEN** a third repair attempt fails for the same task
- **THEN** the task is marked blocked with a compressed failure summary and no further attempt is started

#### Scenario: Repair succeeds within budget
- **WHEN** a repair attempt makes the target test pass before the third failure
- **THEN** the task completes and the recorded attempt count reflects every attempt made

### Requirement: Phase-scoped edit permissions
While either workflow is active, edits to application code SHALL be restricted to the workflow's precondition, after a reproduced regression test for bugfix and after sufficient characterization tests for refactor. Dependency installation and migrations MUST require approval, and verification steps MUST remain read-only.

#### Scenario: Premature edit denied
- **WHEN** an edit to application code is requested before the workflow's precondition is satisfied
- **THEN** the edit is denied and the unmet precondition is reported

#### Scenario: Dependency installation requires approval
- **WHEN** either workflow attempts to install a dependency or run a migration
- **THEN** the action pauses for explicit approval before executing

### Requirement: Outcome recorded in audit and metrics
Each workflow's start, permission grant, and outcome SHALL be written to the audit trail, and the outcome MUST be reflected in project metrics as its own result rather than folded into ordinary task completion.

#### Scenario: Completed bugfix is auditable
- **WHEN** a bugfix completes
- **THEN** the audit trail shows the start, the granted edit permission, and the outcome in chronological order, and the metrics count the fix as a completed bugfix

#### Scenario: Abandoned run is not a success
- **WHEN** a workflow ends blocked or is abandoned
- **THEN** the audit trail records that outcome and the metrics do not count it as a completed change

### Requirement: Entry through the existing command surface
The workflows SHALL be entered only through their documented commands within the existing 21-command surface, and MUST NOT introduce additional top-level commands.

#### Scenario: Bugfix command starts the workflow
- **WHEN** the bugfix command is invoked with a bug report
- **THEN** the workflow starts, produces the bug spec, reproduction questions when needed, and the bugfix task, and requests no new command

#### Scenario: Command surface stays fixed
- **WHEN** the registered command list is inspected
- **THEN** it contains 21 commands, including bugfix and refactor, and no workflow-specific additions
