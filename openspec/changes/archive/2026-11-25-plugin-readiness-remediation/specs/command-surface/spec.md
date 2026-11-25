# Spec Delta

## ADDED Requirements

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
