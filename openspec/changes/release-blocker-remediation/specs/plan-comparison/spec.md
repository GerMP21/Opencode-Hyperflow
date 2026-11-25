# Spec Delta

## MODIFIED Requirements

### Requirement: Activation requires explicit confirmation

Activating a new plan version SHALL require an explicit confirmation from the user, and a re-plan MUST leave the previously active plan and its approval in force until that confirmation is given. A re-plan that fails before the successor is confirmed MUST restore the predecessor's approval and status.

#### Scenario: Unconfirmed plan is not active

- **WHEN** a new plan version is generated and the user does not confirm activation
- **THEN** the previously active plan remains active and the new version is retained as an inactive version

#### Scenario: Confirmation activates

- **WHEN** the user explicitly confirms activation of the new version
- **THEN** the active plan resolves to that version and the change is recorded

#### Scenario: Failed re-plan restores the predecessor

- **WHEN** a re-plan cannot produce the comparison or the successor fails validation
- **THEN** the previously active plan keeps its approval and status, and the new version is left inactive
