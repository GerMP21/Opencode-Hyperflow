# Spec Delta

## ADDED Requirements

### Requirement: Agent posture is enforced, not only documented

The system SHALL parse each packaged and installed agent's permission block and reject any agent that declares `edit: allow` or `bash: allow`, including an allow value inside a glob map. `edit` MAY be `ask` or `deny`; `bash` MAY be `ask` or `deny`; `read` MAY be `allow`. A rejected agent MUST fail the asset check, the install, and the doctor rather than become the effective host rule.

#### Scenario: Shipped agent asks before editing

- **WHEN** the inventory inspects an implementation agent
- **THEN** its `edit` value is `ask` (or `deny` for a read-only agent), and the check passes

#### Scenario: Broader edit declaration is rejected

- **WHEN** an agent file declares `edit: allow`
- **THEN** the asset check fails and names the file and the offending value

#### Scenario: Broader shell declaration is rejected

- **WHEN** an agent file declares `bash: allow` or `bash: { "*": allow }`
- **THEN** the asset check fails and names the file and the offending value

#### Scenario: Planted violation proves the check

- **WHEN** a test fixture adds an agent with `edit: allow`
- **THEN** the check fails, so the passing case is meaningful
