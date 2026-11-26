# Spec Delta

## ADDED Requirements

### Requirement: Decision changes invalidate the plan approval

An accepted decision written after the plan approval SHALL clear the plan approval, because the plan was approved against the decisions that existed at the time. The specification approval MUST NOT be cleared by a decision alone, and change-workflow decisions are exempt because their commands own the approval for the change.

#### Scenario: Decision recorded after plan approval

- **WHEN** an accepted decision is written while the plan approval is recorded
- **THEN** the plan approval becomes false, the specification approval is unchanged, and the active plan is unchanged

#### Scenario: Decision recorded before approval

- **WHEN** a decision is written while the plan approval is not recorded
- **THEN** the approval state is unchanged and no approval is granted

#### Scenario: Decision with no workflow state

- **WHEN** a decision is written in a project with no state file
- **THEN** the decision is written and no approval state is invented

#### Scenario: Re-plan feedback decision

- **WHEN** the re-plan command records its feedback decision after the reject step
- **THEN** the plan approval is already false and this rule does not introduce a second transition
