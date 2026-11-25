# Spec Delta

## ADDED Requirements

### Requirement: Approval request is part of the model tool surface

`hf_request_approval` SHALL be a registered tool with declared arguments for the approval kind and the resources it covers. A valid request SHALL record one pending approval and return its identifier and covered resources. An unknown kind MUST be refused and MUST write nothing. The resolution path MUST NOT be registered as a model tool.

#### Scenario: Worker requests an operation approval

- **WHEN** a worker calls `hf_request_approval` with kind `dependency` and the package name
- **THEN** a pending approval is recorded, its identifier is returned, and the approval is not resolved

#### Scenario: Model cannot resolve an approval

- **WHEN** the model looks for a tool that resolves approvals
- **THEN** no such tool is registered; resolution is available only through the human path

#### Scenario: Unknown kind is refused

- **WHEN** `hf_request_approval` is called with a kind outside the ten
- **THEN** the call is refused, no record is written, and the accepted kinds are listed

### Requirement: State writes cannot grant approvals

`hf_write_state` SHALL accept only non-approval state fields. It MUST NOT accept or write `specsApproved`, `planApproved`, or `dependenciesApproved`. A caller that needs an approval MUST use the approval request and human resolution path.

#### Scenario: Approval fields are absent

- **WHEN** `hf_write_state` is invoked with an `approvals` payload
- **THEN** no approval is granted, the payload is rejected or ignored, and the state approval flags are unchanged

#### Scenario: Self-approval is refused

- **WHEN** the model attempts to grant `specsApproved` through a HyperFlow tool
- **THEN** the operation is refused and the refusal names the approval path as the only route

### Requirement: Task completion stays inside the lifecycle

`hf_update_task` SHALL NOT accept `passed` or `completed`. Those statuses MUST be reachable only through `hf_complete_task`, which requires recorded red-first evidence and the kernel transition. `hf_update_task` MAY still set `pending`, `in_progress`, `blocked`, or `failed`.

#### Scenario: Direct completion is refused

- **WHEN** `hf_update_task` is called with `status: completed`
- **THEN** the call is refused, the task status is unchanged, and the refusal names `hf_complete_task`

#### Scenario: Lifecycle completion still works

- **WHEN** a task is green with recorded evidence and `hf_complete_task` is called
- **THEN** the task becomes completed through the lifecycle and the kernel records the transition
