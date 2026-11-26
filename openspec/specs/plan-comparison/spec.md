# plan-comparison Specification

## Purpose

Defines what a re-plan produces beyond a new plan version: a deterministic comparison against the version it replaces, the lineage that preserves every earlier version, and the decision chain that keeps re-planning history auditable. The capability makes "what changed and why" an artifact of the workflow rather than prose left to model discretion.

## Requirements

### Requirement: Comparison accompanies every re-plan

Every re-plan SHALL produce a comparison artifact between the plan being replaced and the new plan version, in the same operation that writes the new version. A re-plan that cannot produce a comparison MUST fail without changing the active plan.

#### Scenario: Re-plan writes both artifacts
- **WHEN** a re-plan is executed against an active plan
- **THEN** a new plan version and a comparison artifact are written together, and the comparison names both the predecessor and the successor by identifier

#### Scenario: Comparison is not optional
- **WHEN** a re-plan is executed but the comparison cannot be produced
- **THEN** the operation reports the failure, the active plan is unchanged, and the new version is not presented as usable

### Requirement: Comparison enumerates concrete deltas

The comparison SHALL enumerate at minimum the changed assumptions, the added, removed, and changed risks, the change in specification coverage, and the impact on the task graph. A dimension with no change MUST be reported as unchanged rather than omitted.

#### Scenario: Risk changes are listed
- **WHEN** the new plan adds one risk and removes another relative to its predecessor
- **THEN** the comparison lists the added risk and the removed risk in separate sections and separately reports any modified risk

#### Scenario: Spec coverage delta is present
- **WHEN** the new plan covers a specification the predecessor did not
- **THEN** the comparison reports the newly covered specification and the resulting change in coverage

#### Scenario: Task graph impact is stated
- **WHEN** the new plan changes the shape of the task graph, including added, removed, or re-scoped tasks
- **THEN** the comparison describes that impact in terms of the specific tasks affected

### Requirement: Comparison is derived from recorded structures

The comparison SHALL be computed from the recorded plan structures that back each version, and MUST NOT be assembled from free-form prose in either plan document.

#### Scenario: Comparison matches recorded structure
- **WHEN** a comparison is inspected after a re-plan
- **THEN** every listed delta corresponds to a difference in the recorded structures of the two plan versions

#### Scenario: Prose-only differences create no deltas
- **WHEN** two plan versions differ only in narrative wording while their recorded structures are identical
- **THEN** the comparison reports no structural change

### Requirement: Migration steps are part of the comparison

The comparison SHALL include the migration steps that carry an in-progress project from the predecessor plan to the new plan, stating what work already completed remains valid and what must be redone or abandoned.

#### Scenario: In-progress work is classified
- **WHEN** a re-plan occurs after tasks from the predecessor plan have been completed
- **THEN** the comparison states which completed work remains valid and which must be redone or abandoned

#### Scenario: Migration is stated for an untouched plan
- **WHEN** a re-plan occurs before any task from the predecessor plan was started
- **THEN** the comparison states that no migration is required and gives the reason

### Requirement: Triggering feedback is recorded as a decision

The feedback that triggered a re-plan SHALL be stored as a decision record linked to the resulting plan version, and that record MUST capture the dissatisfaction or the new constraint that was expressed.

#### Scenario: Feedback becomes a decision
- **WHEN** a re-plan is executed with feedback
- **THEN** a decision record is written containing the feedback and is linked to the new plan version

#### Scenario: Feedback decision is discoverable
- **WHEN** the project's decisions are listed after a re-plan
- **THEN** the re-plan's triggering feedback appears among them and identifies the plan version it produced

### Requirement: Plan versions form a preserved chain

Each plan version SHALL record the plan version it supersedes, earlier versions MUST be preserved without modification, and the active plan MUST resolve to exactly one version.

#### Scenario: Predecessor is recorded
- **WHEN** a new plan version is created from an existing active plan
- **THEN** the new version records its predecessor and the predecessor's stored content is unchanged

#### Scenario: Active plan resolves uniquely
- **WHEN** the project status is read while several plan versions exist
- **THEN** exactly one version is reported as active and its chain of predecessors is traversable back to the first version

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

### Requirement: Conflicting decisions are superseded, not duplicated

When a decision recorded by a re-plan conflicts with an existing decision, the system SHALL detect the conflict and link the superseding decision through an explicit supersede chain, marking the earlier decision as superseded rather than leaving both effective.

#### Scenario: Conflicting decision supersedes
- **WHEN** a re-plan records a decision that contradicts an accepted decision
- **THEN** the new decision names the earlier decision in its supersede list and the earlier decision is marked superseded

#### Scenario: Non-conflicting decisions coexist
- **WHEN** a re-plan records a decision that does not contradict any accepted decision
- **THEN** both decisions remain effective and no supersede link is created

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
