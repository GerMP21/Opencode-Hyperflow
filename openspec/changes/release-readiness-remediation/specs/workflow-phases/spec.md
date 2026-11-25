# Spec Delta

## MODIFIED Requirements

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
