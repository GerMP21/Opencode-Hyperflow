# Spec Delta

## MODIFIED Requirements

### Requirement: End-to-end runs are recorded like any other gate

When a browser end-to-end suite is configured, executing it SHALL run the configured command and record the result, the duration, and the evidence consistently with other test kinds. When the test map names a repository that is no longer registered, the gate MUST fail with a named reason instead of running the suite in another repository.

#### Scenario: Passing run recorded

- **WHEN** a configured browser end-to-end command exits successfully
- **THEN** a passing result, its duration, and the captured evidence are recorded

#### Scenario: Run is scoped to the owning repository

- **WHEN** a browser end-to-end suite belongs to a registered secondary repository in a multi-repository project
- **THEN** the command runs in that repository and the result is attributed to it

#### Scenario: Missing owning repository fails the gate

- **WHEN** the test map names an owning repository that the workspace no longer registers
- **THEN** the browser gate fails and names the missing repository, and the suite is not run in the primary repository
