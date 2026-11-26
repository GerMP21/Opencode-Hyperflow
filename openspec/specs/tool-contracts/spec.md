# tool-contracts Specification

## Purpose

Defines the public `hf_*` tool surface: which tools a session can call, what arguments each accepts, what result each returns, and how each refuses work it cannot legitimately perform. Commands, quality gates, and the implementation loop all depend on these contracts being uniform and executable.

## Requirements

### Requirement: One authoritative tool registry
The tool surface SHALL consist of the 36 tools named by the PRD, each defined once in a single registry, together with any additional tool the documentation declares as a named addition. Adding a source file MUST NOT add a tool, and every exposed name MUST appear in that registry.

#### Scenario: Registry matches the required surface
- **WHEN** the registry is compared against the PRD's named tool list and the documentation's declared additions
- **THEN** every PRD tool is present, every additional entry is declared in the documentation, and no tool is present in one set only

#### Scenario: A stray file is added
- **WHEN** a tool implementation file exists in the assets tree but has no registry entry
- **THEN** the tool is not exposed to the host and the contract check fails, so the file can never become a divergent second surface

### Requirement: Declared arguments and stable results
Every registry entry SHALL declare the arguments it accepts and the shape of the result it returns. A call MUST be rejected when it supplies an undeclared argument or omits a required one, and a given tool's result fields MUST keep the same names and meanings on every call, including refusals.

#### Scenario: Argument does not match the declaration
- **WHEN** a call supplies an argument the entry does not declare, or omits a required argument
- **THEN** the call is rejected with a message naming the offending argument, and the tool body does not run

#### Scenario: Result shape is consistent
- **WHEN** the same tool is called once successfully and once with a refusal
- **THEN** both results carry the same outer fields, differing only in status and payload

### Requirement: Argument schemas converted for the host
Argument schemas SHALL be declared in a form the OpenCode 2 host accepts — JSON Schema or Effect Schema — and any other declarative schema MUST be converted before registration, so the host validates arguments with the same schema the tool enforces.

#### Scenario: A converted schema reaches the host
- **WHEN** a tool declares its arguments in a schema library the host does not consume natively
- **THEN** registration converts it to a host-accepted schema, and the host rejects a call that violates the converted schema

#### Scenario: Schema cannot be converted
- **WHEN** a registry entry's argument declaration cannot be expressed as a host-accepted schema
- **THEN** registration fails with a diagnostic naming the entry rather than exposing a tool with unvalidated arguments

### Requirement: Structured refusal instead of an exception
A tool call that cannot satisfy its preconditions SHALL return a structured refusal naming the unmet precondition and the next legal action, and MUST NOT throw, abort the session, or modify project state.

#### Scenario: Tool called in the wrong phase
- **WHEN** a tool is invoked in a phase where its precondition does not hold
- **THEN** it returns a refusal naming the current phase, the unmet precondition, and the next legal action, and no artifact or state file changes

#### Scenario: Required input artifact is absent
- **WHEN** a tool is invoked and its input artifact does not exist or cannot be read
- **THEN** it returns a refusal naming the missing path, and the session continues

### Requirement: Tools never change the workflow phase
No tool SHALL set the workflow phase; a request to write a phase SHALL be refused or ignored and MUST leave `.hyperflow/state.json` unchanged, because phase changes belong to the workflow kernel alone.

#### Scenario: State write includes a phase
- **WHEN** a state-writing tool receives a payload containing a phase value
- **THEN** the phase is not applied, the stored phase is unchanged, and the result reports the refusal and names the kernel as the required path

#### Scenario: Phase change is attempted indirectly
- **WHEN** any tool other than the kernel writes workflow state
- **THEN** the automated check fails, because only the kernel is permitted to author the phase field

### Requirement: Tools report the evidence they produced
Every tool that produces an artifact, command output, or measurement SHALL report the evidence it produced — path, identifier, and status — in its result, and a tool that produced no evidence MUST state that explicitly rather than reporting bare success.

#### Scenario: A command produces a log
- **WHEN** a test, lint, or typecheck tool runs a command that fails
- **THEN** the result reports the log path, the failure status, and a compressed failure summary, and the log exists at that path

#### Scenario: A measurement is recorded
- **WHEN** the coverage tool runs
- **THEN** the result reports the parsed coverage percentage and the artifact path, and does not treat that percentage as a required gate

### Requirement: Bounded implementation lifecycle
The implementation lifecycle SHALL be exposed as deterministic tools that begin a task, record an attempt, and complete a task. Completion MUST require evidence that a test failed before the passing run, and repair attempts MUST be bounded so that exceeding the bound marks the task blocked.

#### Scenario: Completion without a failing test first
- **WHEN** a task completion is requested and no failing-test attempt was recorded for the current task
- **THEN** the completion is refused and the refusal names the missing red-phase evidence

#### Scenario: Repair bound is exceeded
- **WHEN** a fourth failed repair attempt is recorded for one task
- **THEN** the task is marked blocked with a compressed failure summary, and further attempts for that task are refused until it is unblocked

### Requirement: Every registry entry is exercised automatically
An automated contract check SHALL invoke every registry entry against a fixture project root and MUST fail when an entry's declared arguments or result shape disagrees with the behavior of the code it calls.

#### Scenario: Signature drifts
- **WHEN** a tool passes a value whose type or structure does not match the implementation it calls, or reads a result field the implementation does not return
- **THEN** the contract check fails and names the tool and the mismatched field

#### Scenario: Coverage of the registry
- **WHEN** the contract check runs
- **THEN** it reports one outcome per registry entry, and an entry with no exercised outcome fails the check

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

### Requirement: Command-running tools accept only configured commands

A HyperFlow tool that runs a command SHALL accept a named test kind or a command that matches the project's test map or an approved quality-gate command. It MUST NOT execute an arbitrary command string. A command outside that set, or a configured command that resolves to a deployment, MUST be refused with the accepted commands named, and the deploy MUST NOT execute.

#### Scenario: Configured test command runs

- **WHEN** `hf_run_tests` is called with the unit test kind and the test map configures a unit command
- **THEN** the configured command runs and its result is returned

#### Scenario: Arbitrary command is refused

- **WHEN** `hf_run_tests` is called with `docker compose up -d`
- **THEN** the tool refuses the command and does not execute it

#### Scenario: Unknown kind is refused

- **WHEN** a command-running tool is called with a kind the test map does not configure
- **THEN** the call is refused and the configured kinds are listed

#### Scenario: Configured deploy command is refused

- **WHEN** the test map configures a deploy command, such as `docker compose up` or `bash scripts/deploy.sh`, for a test kind
- **THEN** the command-running tool refuses to execute it, names the configured command as a deployment, and records the refusal

#### Scenario: A configured non-deploy command is unaffected

- **WHEN** the test map configures `npm test` and the unit kind is run
- **THEN** the command executes normally, because only deployment operations are refused by this rule

### Requirement: Plan activation does not grant approval

The plan-activation tool SHALL NOT write any approval flag. It MUST activate a plan only when the plan approval is already recorded through the human-initiated path, and MUST refuse otherwise, leaving the plan and the state unchanged.

#### Scenario: Model activation without a recorded approval

- **WHEN** the model calls the plan-activation tool while the plan approval is not recorded
- **THEN** the call is refused, the plan stays in its previous status, and the state approval flags are unchanged

#### Scenario: Activation after a recorded approval

- **WHEN** the plan approval has been recorded by the human-initiated command path
- **THEN** the activation makes the plan active without writing an approval flag

#### Scenario: Activation never changes the approval record

- **WHEN** the plan-activation tool succeeds
- **THEN** the approval flags and records are exactly as they were before the call

### Requirement: Project specification writes are phase-scoped

A tool that writes a project specification SHALL be permitted only in the PRD-ingestion and spec phases. It MUST refuse in planning, implementation, verification, and release phases, and the refusal MUST name the phase that owns specification changes.

#### Scenario: Late specification write refused

- **WHEN** the project specification writer is called while the project is in `IMPLEMENTING`
- **THEN** the call is refused, nothing is written, and the refusal names the specification phase

#### Scenario: Specification phase write allowed

- **WHEN** the writer is called while the project is in `SPEC_DRAFTED` or `PRD_ATOMIZED`
- **THEN** the specification is written

#### Scenario: Change-workflow specification is unaffected

- **WHEN** a bugfix or refactor command creates its change-scoped specification
- **THEN** it is not routed through the project specification writer and this restriction does not apply
