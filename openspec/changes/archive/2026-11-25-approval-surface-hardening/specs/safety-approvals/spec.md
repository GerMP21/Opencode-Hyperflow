# Spec Delta

## ADDED Requirements

### Requirement: Approval resolution is human-only

Only a human-initiated path SHALL resolve an approval: the CLI approve/reject command, or a host permission assertion when the host exposes one. The model MUST NOT be able to call a resolution tool. A resolution SHALL record the decision, the covered resources, and the time, and SHALL append an audit event. An unresolved request remains pending.

#### Scenario: User approves a pending request

- **WHEN** the user runs the approve command with a pending approval identifier
- **THEN** the record becomes approved with its resources and timestamp, and the grant is usable by the permission layer

#### Scenario: Model cannot self-resolve

- **WHEN** the model attempts to resolve an approval through any registered tool
- **THEN** the attempt is refused; the request stays pending

#### Scenario: Unknown approval id

- **WHEN** the user resolves an identifier that does not exist
- **THEN** nothing is written and the refusal names the identifier

### Requirement: Privileged tools are not read operations

The tool guard SHALL classify approval, state-writing, task-status, and lifecycle tools as privileged rather than read. A privileged tool MUST pass the phase rules that govern its effect, and a tool that would grant an approval MUST be refused for the model.

#### Scenario: Approval tool is privileged

- **WHEN** the model invokes a tool that would change an approval
- **THEN** the guard refuses it before the tool runs

#### Scenario: Ordinary state reads stay allowed

- **WHEN** the model calls a read-only HyperFlow tool such as `hf_read_state`
- **THEN** the call proceeds without an approval prompt
