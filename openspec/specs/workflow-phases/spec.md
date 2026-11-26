# workflow-phases Specification

## Purpose

Defines the authoritative workflow state machine: which phase a HyperFlow project is in, how a phase may change, what must be true before a phase is entered, and how approvals are recorded. The phase model is the contract between commands, tools, quality gates, and release automation; every other capability depends on it being the single source of truth.

## Requirements

### Requirement: Single phase authority
The workflow state SHALL have exactly one phase value at a time, and only the workflow kernel SHALL write it. Command and tool code MUST NOT set `state.phase` directly.

#### Scenario: Command attempts a direct phase write
- **WHEN** a command implementation writes a `phase` field into `.hyperflow/state.json` without going through the workflow kernel
- **THEN** the repository's automated check fails, because `phase` may only be assigned by the kernel

#### Scenario: Kernel advances a phase
- **WHEN** the kernel executes a transition whose target phase is legal from the current phase
- **THEN** `.hyperflow/state.json` is updated atomically and records the phase, the timestamp, and the transition in the audit log

### Requirement: Complete phase model
The workflow SHALL support exactly these 21 phases: EMPTY, INITIALIZED, STACK_UNKNOWN, STACK_SELECTED, PRD_CAPTURED, PRD_ATOMIZED, SPEC_DRAFTED, SPEC_BLOCKED, SPEC_CONFIRMED, PLAN_DRAFTED, PLAN_REJECTED, PLAN_CONFIRMED, TASKS_READY, TEST_STRATEGY_READY, IMPLEMENTING, IMPLEMENTED, VERIFYING, VERIFIED, SHIP_READY, HANDOFF_READY, BLOCKED.

#### Scenario: Every phase is reachable
- **WHEN** the full workflow is exercised from an empty project through to handoff
- **THEN** each of the 21 phases is entered at least once, and none is declared but unreachable

#### Scenario: Phase is reported
- **WHEN** a user asks for the project status
- **THEN** the reported phase is one of the 21 defined phases and matches `.hyperflow/state.json`

### Requirement: Illegal transitions refused

The kernel SHALL refuse any transition that is not listed as legal in the transition table. The table MUST enumerate the legal predecessor set of every one of the 21 phases and MUST omit at minimum SPEC_DRAFTED to IMPLEMENTING, PLAN_DRAFTED to SHIP_READY, PLAN_REJECTED to TASKS_READY, IMPLEMENTING to SHIP_READY, BLOCKED to SHIP_READY, and STACK_UNKNOWN to PLAN_DRAFTED.

#### Scenario: Blocked project cannot ship

- **WHEN** any command attempts to move a project in phase BLOCKED to SHIP_READY
- **THEN** the kernel refuses the transition, the phase is unchanged, and the refusal is recorded in the audit log with the attempted target phase

#### Scenario: Unknown stack blocks planning

- **WHEN** a planning command is invoked while the project is in phase STACK_UNKNOWN
- **THEN** the kernel refuses the transition to PLAN_DRAFTED and the command reports the unresolved stack as the blocker

#### Scenario: Unlisted transition is refused

- **WHEN** a transition between two phases that the table does not record as legal is requested, such as EMPTY to HANDOFF_READY
- **THEN** the kernel refuses it and reports the current phase, the attempted target, and the next legal action

#### Scenario: Every phase has a predecessor set

- **WHEN** the transition table is inspected
- **THEN** each of the 21 phases appears with the phases that may enter it, and the complete workflow journey from EMPTY to HANDOFF_READY uses only listed transitions

### Requirement: Implementation entry preconditions
A transition into IMPLEMENTING SHALL be permitted only when the stack is known, the specs and the plan are approved, a current task is set, and required dependency approvals are present.

#### Scenario: Missing approvals block implementation
- **WHEN** a transition into IMPLEMENTING is attempted while the plan is not approved
- **THEN** the kernel refuses the transition and reports which approval is missing

#### Scenario: Dependency approval is required
- **WHEN** a transition into IMPLEMENTING is attempted while the current task declares a dependency that has not been approved
- **THEN** the kernel refuses the transition and names the unapproved dependency

### Requirement: Durable approval records
Approvals for specifications, plans, and dependencies SHALL be recorded durably in the workflow state, with the kind of approval and the time it was granted, and SHALL survive process restarts.

#### Scenario: Approval persists across sessions
- **WHEN** a plan is approved in one session and the workflow is resumed in a later session
- **THEN** the approval is still recorded and the plan is no longer reported as blocking

#### Scenario: Approval history is inspectable
- **WHEN** the project state is inspected
- **THEN** the approval records list the kind of approval and its timestamp in chronological order

### Requirement: Blockers are reported, not thrown
A command that cannot legally advance the workflow SHALL return the list of blocking reasons and leave the project state unchanged, rather than raising an unhandled error.

#### Scenario: Command blocked by missing prerequisite
- **WHEN** a command is invoked and its precondition phase has not been reached
- **THEN** the command returns the current phase, the blocking reasons, and the next legal action, and no artifact or state file is modified

### Requirement: State survives version changes
When the on-disk state schema version is older than the current version, the system SHALL migrate it before validating it, and SHALL recover a state that cannot be migrated into BLOCKED rather than discarding it.

#### Scenario: Legacy state is migrated
- **WHEN** a project whose state file predates the current schema version is opened
- **THEN** the state is migrated to the current version and the migration is recorded in the audit log

#### Scenario: Unrecoverable state becomes blocked
- **WHEN** a state file cannot be interpreted under any known schema version
- **THEN** the project is placed in phase BLOCKED with a diagnostic naming the file and the reason, and the original file is preserved
