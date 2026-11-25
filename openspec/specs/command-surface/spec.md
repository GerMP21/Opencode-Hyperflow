# command-surface Specification

## Purpose

Defines the behavior of the 21 user-facing `/hf-*` commands: the inputs they accept, the preconditions they enforce before any work begins, the artifacts they produce, and how they advance the workflow. This is the only interface users invoke directly, and it is the contract that binds prompts, tools, and the workflow kernel together.

## Requirements

### Requirement: Complete and stable command surface
The system SHALL expose exactly these 21 user-facing commands: `init`, `load-prd`, `spec`, `bugfix`, `refactor`, `clarify`, `plan`, `replan`, `tasks`, `testmap`, `implement`, `next`, `loop`, `verify`, `fuzz`, `ablate`, `review`, `ship`, `status`, `handoff`, and `reset`. Each command MUST be invocable and MUST perform the behavior its specification assigns to it.

#### Scenario: Every command is invocable
- **WHEN** a user invokes any of the 21 documented commands in an initialized project
- **THEN** the command is recognized, accepts its documented input, and either completes or reports a documented precondition blocker, and no command is reported as unknown or unimplemented

#### Scenario: The surface stays at 21 commands
- **WHEN** the installed command list is inspected after v1.0 features are added
- **THEN** it contains exactly the 21 documented commands, and new behavior appears inside an existing command rather than as an additional user-facing command

#### Scenario: Bugfix and refactor commands run their workflows
- **WHEN** `/hf-bugfix` is invoked with a bug report or `/hf-refactor` with a refactor goal
- **THEN** the corresponding regression-first or characterization-first workflow starts, and the command reports the created specification and task artifacts

### Requirement: Preflight before side effects
Every command SHALL evaluate its preconditions before performing any write, and a command whose preconditions are unmet MUST return the current phase, the blocking reasons, and the next legal action while leaving state and artifacts unchanged.

#### Scenario: Command invoked too early
- **WHEN** `/hf-implement` is invoked while no task graph exists
- **THEN** the command returns the missing task graph as the blocker and writes no code, artifact, or state change

#### Scenario: Blocked command is repeatable
- **WHEN** a command is refused because a precondition is unmet and the same invocation is repeated
- **THEN** the same blocker set is reported and nothing has changed in between

### Requirement: Kernel-mediated advancement
A command SHALL advance the workflow phase only by requesting a transition from the workflow kernel, and MUST NOT write the phase value itself.

#### Scenario: Command completes a phase
- **WHEN** a command's assigned work finishes successfully
- **THEN** the resulting phase change is produced by a kernel transition and recorded in the audit log with the command that requested it

#### Scenario: Target phase is illegal
- **WHEN** a command completes its work but its target phase is not legal from the current phase
- **THEN** the transition is refused, the phase is unchanged, and the command reports the refusal instead of claiming success

### Requirement: Documented artifacts per command
Each command SHALL create or update the artifacts its specification names, at the documented locations, within one invocation, and MUST NOT report success when a required artifact was not written.

#### Scenario: Planning produces architecture and contracts
- **WHEN** `/hf-plan` completes successfully
- **THEN** a new plan version is written, the architecture and contract artifacts named by the command specification exist, and the active plan reference changes only after approval

#### Scenario: Task graph is dependency-aware
- **WHEN** `/hf-tasks` completes
- **THEN** the written task graph records dependencies between tasks and every task carries a done condition and its expected test types

#### Scenario: PRD ingestion is indexed
- **WHEN** `/hf-load-prd` completes for a supported document
- **THEN** the raw source, a section-to-artifact index, and the extracted atomic specifications, questions, and decisions are all written

### Requirement: Test-first implementation
`/hf-implement` SHALL establish the targeted test before changing implementation code, and MUST refuse to proceed when the targeted test already passes.

#### Scenario: Test already passes
- **WHEN** `/hf-implement` is invoked for a task whose targeted test exists and passes before any code change
- **THEN** the command refuses to implement, reports that no failing test was observed, and leaves implementation code unchanged

#### Scenario: Red then green
- **WHEN** `/hf-implement` runs for a task with a reproducible failing targeted test
- **THEN** implementation code is changed only after the failure is observed, and the task status is updated after the targeted test passes

### Requirement: Bounded autonomous loop
`/hf-loop` SHALL advance the workflow across multiple tasks without user input, and MUST stop at an approval checkpoint, a blocker, a destructive action, a dependency installation, a re-planning need, or the repair limit.

#### Scenario: Loop halts at an approval checkpoint
- **WHEN** the next legal action requires an approval that has not been granted
- **THEN** `/hf-loop` stops before performing that action, reports the required approval, and updates the handoff

#### Scenario: Loop halts at the repair limit
- **WHEN** a task has exhausted its permitted repair attempts without passing
- **THEN** `/hf-loop` stops, reports the failing task and the attempted repairs as a blocker, and does not continue to another task

#### Scenario: Loop never skips approvals
- **WHEN** `/hf-loop` runs across several phases
- **THEN** no transition that requires an approval occurs without that approval being present, and each major step updates the handoff

### Requirement: Task selection for next work
`/hf-next` SHALL select the next unblocked task using dependency order, priority, risk, and testability, and MUST NOT select a task whose dependencies are incomplete.

#### Scenario: Dependencies are respected
- **WHEN** `/hf-next` runs while the highest-priority task depends on an unfinished task
- **THEN** a task whose dependencies are satisfied is selected and the reason for the selection is reported

### Requirement: Evidence-derived review
`/hf-review` SHALL write its findings to `.hyperflow/verification/review.md`, and every finding MUST cite the artifact, file, test result, or log that supports it. Review MUST be read-only with respect to code and workflow artifacts.

#### Scenario: Finding cites evidence
- **WHEN** `/hf-review` reports a spec-compliance or test-quality finding
- **THEN** the finding names the specification, file, or test result that grounds it

#### Scenario: No evidence, no finding
- **WHEN** no supporting evidence exists for a suspected issue
- **THEN** the issue is not reported as a finding and is at most recorded as an unverified observation

#### Scenario: Review is read-only
- **WHEN** `/hf-review` runs
- **THEN** application code and workflow artifacts other than the review output are unmodified

### Requirement: Status reports the full picture
`/hf-status` SHALL report the current phase, the active plan, the current task, the completed and blocked task lists, the unresolved questions, recent decisions, quality gate status, and the next recommended action.

#### Scenario: Unresolved questions are listed
- **WHEN** `/hf-status` runs while unresolved questions exist
- **THEN** each unresolved question appears in the output, identified by its question ID

#### Scenario: Task lists are separated
- **WHEN** `/hf-status` runs after some tasks have completed and others have blocked
- **THEN** completed and blocked tasks are listed separately from the task currently in progress

#### Scenario: Status at any time
- **WHEN** `/hf-status` is invoked in any phase, including BLOCKED
- **THEN** a status is produced from recorded state and artifacts rather than failing

### Requirement: Reset scopes and approval
`/hf-reset` SHALL support the soft, task, and full modes, and full mode MUST require explicit approval before discarding workflow artifacts.

#### Scenario: Full reset needs approval
- **WHEN** `/hf-reset full` is invoked without an approval for that reset
- **THEN** the command reports the approval requirement and discards nothing

#### Scenario: Scoped resets stay scoped
- **WHEN** a soft reset or a task reset is invoked
- **THEN** only transient logs or the current task are reset respectively, and approved specifications, plans, and decisions are preserved

### Requirement: Deferred questions stay low-risk only
`/hf-clarify` SHALL resolve answered questions and MUST defer a question only when that question is classified as low risk; a question that blocks specifications, stack selection, or a required approval MUST remain mandatory until answered.

#### Scenario: Blocking question cannot be deferred
- **WHEN** a deferral is attempted for a question that blocks specifications or a required approval
- **THEN** the question remains unresolved and the command reports why deferral is not permitted

#### Scenario: Low-risk question is deferred
- **WHEN** a low-risk question is deferred
- **THEN** it is recorded as deferred with its risk classification and is no longer reported among unresolved questions

### Requirement: Phase-scoped write authority
A command SHALL modify only the file classes permitted in its current phase: PRD-ingestion, specification, planning, and re-planning commands MUST NOT modify application code, and implementation, bugfix, and refactor commands MUST modify application code only after the required test precondition is met.

#### Scenario: Spec phase cannot touch code
- **WHEN** `/hf-spec` runs in the specification phase
- **THEN** only `.hyperflow/` artifacts are written and application code is unchanged

#### Scenario: Planning preserves earlier plans
- **WHEN** `/hf-replan` runs with feedback
- **THEN** earlier plan versions are preserved, the feedback is recorded as a decision, and application code is unchanged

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

### Requirement: Failure reports state whether the command ran

A command that returns a failure SHALL report whether it refused at preflight or ran and failed. A preflight refusal MUST state that nothing was run. A command that executed MUST NOT claim that nothing was run, and MUST list the blockers or the failed step.

#### Scenario: Preflight refusal

- **WHEN** a command is refused before its module runs
- **THEN** the report says the command refused its preflight and nothing was run

#### Scenario: Post-run failure

- **WHEN** a command's module runs and reports a blocker
- **THEN** the report says the command ran and failed, and names the blocker, without claiming that nothing was run

### Requirement: Gate-changing inputs are explicit

A command SHALL derive an approval, a confirmation, or a destructive mode from an explicit token only: a `--flag` for an approval or confirmation, or the first positional token for a mode. A matching word occurring elsewhere in the prompt MUST NOT change the command's effect.

#### Scenario: Prose does not approve a plan

- **WHEN** the user invokes `/hf-plan design the approve-button flow` without `--approve`
- **THEN** the plan is written as a draft and no approval is recorded

#### Scenario: Explicit approval token

- **WHEN** the user invokes `/hf-plan --approve`
- **THEN** the plan approval is recorded through the human-initiated path

#### Scenario: Prose does not select a destructive mode

- **WHEN** the user invokes `/hf-reset the full design needs a rethink` without the full mode token
- **THEN** the default reset scope is used, not the full reset

#### Scenario: First positional token selects the mode

- **WHEN** the user invokes `/hf-reset full` or `/hf-implement complete`
- **THEN** the full reset or the complete action is selected

#### Scenario: Confirmation requires its flag

- **WHEN** the user invokes `/hf-ship` with a dirty tree and no `--confirm`
- **THEN** shipping is refused and the modified paths are listed
