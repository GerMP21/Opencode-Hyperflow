# Spec Delta

## ADDED Requirements

### Requirement: Read-only commands are legal without a task

A command that does not advance the workflow phase SHALL be preflighted without a target phase and MUST NOT require a task id. It MUST be available in every phase it declares, including `IMPLEMENTING`.

#### Scenario: Status during implementation

- **WHEN** `/hf-status` is invoked while the project is in `IMPLEMENTING`
- **THEN** preflight passes and the command reports the phase, current task, and blockers

#### Scenario: Next during implementation

- **WHEN** `/hf-next` is invoked while the project is in `IMPLEMENTING` and a ready task exists
- **THEN** preflight passes and the command selects the next task

#### Scenario: Change workflow during implementation

- **WHEN** `/hf-bugfix` or `/hf-refactor` is invoked while the project is in `IMPLEMENTING`
- **THEN** the command reaches its own validation instead of being refused with `TASK_REQUIRED`

### Requirement: Task id is required only when advancing to implementation

A task id SHALL be supplied to the kernel only for a command whose target phase is `IMPLEMENTING`. A missing task id MUST NOT be manufactured for an inspecting command, and an advancing command without one MUST still be refused with `TASK_REQUIRED`.

#### Scenario: Advancing command without a task

- **WHEN** `/hf-implement` is invoked with no task id and no current task
- **THEN** it is refused with `TASK_REQUIRED`

#### Scenario: Inspecting command has no task

- **WHEN** any inspecting command runs with no current task
- **THEN** no task-required blocker is produced

### Requirement: Declared command phases are enforced

The registry's declared phase set SHALL be checked during preflight. A command invoked outside its declared phases MUST be refused with the current phase and the phases it accepts. The declared set MUST agree with the kernel's legal entry set for the command's target phase.

#### Scenario: Wrong phase is named

- **WHEN** a command is invoked in a phase outside its declared set
- **THEN** the refusal names the current phase and the accepted phases

#### Scenario: Verify phases agree

- **WHEN** `/hf-verify` declares `IMPLEMENTING`
- **THEN** either the kernel accepts `VERIFIED` from `IMPLEMENTING` or the declared set is corrected to `IMPLEMENTED`, `VERIFYING`, and `VERIFIED`
