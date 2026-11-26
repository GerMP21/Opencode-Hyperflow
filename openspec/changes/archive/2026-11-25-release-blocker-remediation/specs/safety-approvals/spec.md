# Spec Delta

## ADDED Requirements

### Requirement: Approval is invalidated when approved content changes

The specification approval and the plan approval SHALL be invalidated when a project specification is added or changed after they were granted. A tool that writes a project specification MUST clear both flags. Change-workflow specifications (`SPEC-BUG-*`, `SPEC-REFACTOR-*`) are exempt: their commands own their approvals.

#### Scenario: Spec added after approval

- **WHEN** a project specification is written while the spec and plan approvals are recorded
- **THEN** both approvals become false, and implementation entry reports the missing approvals instead of proceeding

#### Scenario: Change-workflow spec keeps the project approval

- **WHEN** a bugfix or refactor command writes its change-scoped specification
- **THEN** the project specification and plan approvals are unchanged

#### Scenario: Re-approving specs without re-planning

- **WHEN** the specification approval is recorded again after a late specification write, without a new plan
- **THEN** implementation entry still reports the missing plan approval, because the plan approval was invalidated with it
