# Spec Delta

## ADDED Requirements

### Requirement: A failed re-plan leaves no active successor

A re-plan that fails before the successor is confirmed SHALL restore the predecessor's approval, status, and phase, and MUST leave the new version as an inactive draft. A successor that was marked active before a failed activation MUST be reset to draft.

#### Scenario: Comparison failure restores the phase

- **WHEN** the comparison cannot be produced after the reject step
- **THEN** the predecessor keeps its approval, status, and phase, and the new version stays a draft

#### Scenario: Validation failure restores the phase

- **WHEN** the successor fails plan validation
- **THEN** the predecessor keeps its approval, status, and phase, and the new version stays a draft

#### Scenario: Activation failure resets the successor

- **WHEN** the successor validates but the activation transition fails
- **THEN** the successor is reset to draft, the predecessor is restored, and the failure names the blocker

#### Scenario: History is retained

- **WHEN** any of these failures occurs
- **THEN** the recorded feedback decision and the draft plan remain on disk as history and no approval is granted
