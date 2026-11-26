# safety-approvals Specification

## Purpose

Defines the permission posture that governs what the model is allowed to read, write, run, and ship while a HyperFlow project is in each phase. It is the contract that keeps destructive work behind human approval and keeps every phase inside the paths it is allowed to touch.

## Requirements

### Requirement: Default permission posture
The system SHALL apply one default permission posture in every phase: reads are allowed without a prompt; edits, shell commands, dependency installs, file deletion, migrations, and commits require approval; deployment is denied. An installed agent definition that declares broader edit or shell access than this posture MUST be rejected by the asset check.

#### Scenario: Shipped agent widens the default
- **WHEN** an installed agent definition declares edit or shell access broader than the default posture
- **THEN** the asset check fails, names the offending agent, and the broader declaration is not treated as the effective rule

#### Scenario: Read proceeds without a prompt
- **WHEN** the model reads a project file during any phase that permits reading it
- **THEN** the read completes without an approval request

### Requirement: Refusal without a grant
An operation in an approval-requiring category MUST be refused unless a grant exists for that operation and the resources it targets. The refusal SHALL name the operation, its category, and the approval that would unblock it, and MUST NOT be reported to the model or the user as success.

#### Scenario: Deletion without approval
- **WHEN** the model attempts to delete project files without a deletion grant covering those paths
- **THEN** the operation is refused, the files remain, and the refusal lists the paths that were not deleted and the approval kind required

#### Scenario: Grant scoped to resources
- **WHEN** a grant exists for one set of paths and the model attempts the same operation against a different path
- **THEN** the operation is refused because the grant does not cover the new target

### Requirement: Ten approval kinds
The system SHALL support exactly ten requestable approval kinds: accept atomic specs, accept architecture plan, activate re-planned plan, install dependency, run migration, modify security-critical code, delete files, commit changes, deploy, and allow behavior change during refactor. Each grant SHALL record its kind, the resources it covers, and the time it was granted, and SHALL survive process restarts.

#### Scenario: Grant survives a restart
- **WHEN** a migration approval is granted in one session and the project is reopened in a later session
- **THEN** the grant is still present, still covers the same resources, and the migration is no longer reported as blocked

#### Scenario: Approval history is inspectable
- **WHEN** the recorded approvals are inspected
- **THEN** each entry reports its kind, covered resources, and timestamp in chronological order

#### Scenario: Kind outside the set rejected
- **WHEN** an approval is requested for a category that is not one of the ten kinds
- **THEN** the request is refused and no grant is recorded

### Requirement: Phase-scoped path and operation rules
Each phase SHALL declare the paths it is allowed to write and the operations it is allowed to run, drawn from the PRD phase-safety table. A write or operation outside the active phase's declaration MUST be refused, and the refusal SHALL identify the phase, the attempted target, and the rule that blocked it.

#### Scenario: Spec phase cannot touch application code
- **WHEN** the workflow is in the spec phase and the model attempts to write an application source file
- **THEN** the write is refused, only paths under the HyperFlow artifact tree remain writable, and destructive shell commands are refused

#### Scenario: Planning reads but does not write code
- **WHEN** the workflow is in the planning phase and the model writes to application code
- **THEN** the write is refused while reads of application code continue to succeed

#### Scenario: Implementation installs with approval
- **WHEN** the workflow is in the implementation phase and the model attempts a dependency install or a migration
- **THEN** the operation is refused until the matching approval kind is granted

### Requirement: Bugfix regression-first gate
While the workflow is in the bugfix phase, edits to application code SHALL be refused until a regression test reproducing the defect exists and is traceable to the bug specification. The refusal SHALL name the missing regression test, and bug specification traceability MUST be preserved in the resulting artifact.

#### Scenario: Edit before regression test
- **WHEN** the workflow is in the bugfix phase and the model attempts an application code edit before a regression test exists
- **THEN** the edit is refused and the refusal states that a reproducing regression test is required first

#### Scenario: Edit after regression test
- **WHEN** a regression test traceable to the bug specification exists
- **THEN** application code edits are permitted for that bugfix work

### Requirement: Refactor characterization-first gate
While the workflow is in the refactor phase, edits to application code SHALL be refused until characterization tests exist or are confirmed sufficient. A change to observable behavior MUST require an explicit grant of the behavior-change approval kind.

#### Scenario: Edit before characterization tests
- **WHEN** the workflow is in the refactor phase and the model attempts an application code edit with no characterization tests recorded
- **THEN** the edit is refused and the refusal asks for characterization tests or a confirmation that existing tests are sufficient

#### Scenario: Behavior change needs approval
- **WHEN** a refactor edit would change observable behavior and no behavior-change grant exists
- **THEN** the edit is refused, and after the grant is recorded the same edit is permitted and the grant is linked to it

### Requirement: Deployment denied in release

Deployment SHALL be denied in every phase. No deploy command, deploy script invocation, launcher-wrapped command, composed command, tool-routed command, or deploy approval is permitted to result in a deployment. Denial MUST be decided from the parsed action — executable, subcommand, and script target — after skipping launcher wrappers and the values of options that precede a subcommand. A command the parser cannot resolve stays `shell` and MUST NOT be reported as a deployment. Release remains artifact generation only.

#### Scenario: Direct deploy attempt

- **WHEN** the model attempts a deploy command during the release phase
- **THEN** the deployment does not run and the report states that release produces artifacts only and never deploys

#### Scenario: Deploy script invocation

- **WHEN** the model runs a package-manager deploy script (`npm run deploy`), a task-runner deploy target (`make deploy`), or an interpreter over a deploy-named script (`bash scripts/deploy-prod.sh`, `./scripts/deploy.sh`)
- **THEN** the operation is denied as a deployment, because the script target resolves to a deploy rather than to an ordinary shell command

#### Scenario: Launcher and option-value composition

- **WHEN** a deploy is reached through a launcher (`npx`, `pnpm dlx`, `bunx`, `xargs`, `timeout`) or with option values between the executable and its subcommand (`docker compose -f docker-compose.yml up -d`, `docker compose --profile prod up`)
- **THEN** the operation is denied as a deployment instead of being permitted as `shell`

#### Scenario: Composed deploy attempt

- **WHEN** a deploy action is reached through a composed or indirect command rather than a literal deploy command
- **THEN** the deployment is denied in the same way, because denial is decided by the resolved action rather than by matching a substring

#### Scenario: Tool-routed deploy attempt

- **WHEN** a deploy-adjacent command is passed to a HyperFlow tool instead of the host's shell tool
- **THEN** the tool refuses the command and the deployment does not run

#### Scenario: Deploy approval does not enable deployment

- **WHEN** a deploy approval has been recorded
- **THEN** deployment still does not run and the recorded approval is reported as having no deployment effect

### Requirement: Refusals block rather than advance
A refused operation MUST NOT advance the workflow. When the refusal leaves the current phase unable to proceed, or occurs outside any defined phase, the project SHALL enter or remain in BLOCKED with a recorded reason, and the block MUST be visible to the next session.

#### Scenario: Destructive attempt outside the workflow
- **WHEN** a destructive operation is attempted while the project is outside a defined workflow phase
- **THEN** the project is reported as blocked with the refused operation and reason recorded, and the phase does not advance

#### Scenario: Block surfaces on resume
- **WHEN** a later session opens a project that was blocked by a refusal
- **THEN** status reports the block and the refusing rule before any further action is taken

### Requirement: Effective rules in session context
At the start of a session the system SHALL place the effective permission rules for the current phase into the model's context: allowed paths, approval-required operations, and denied operations. The injected rules MUST match those enforced and MUST be refreshed when the phase changes.

#### Scenario: Rules follow the phase
- **WHEN** the workflow moves from the planning phase to the implementation phase within one session
- **THEN** the model's context reflects the implementation phase rules, including that application code is editable and installs and migrations need approval

#### Scenario: Injected rules match enforcement
- **WHEN** the model acts on a rule shown in its session context
- **THEN** the outcome matches that rule, and no allowed action is refused or refused action is allowed without the rule changing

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

The tool guard SHALL classify every HyperFlow tool by its effect. A tool that writes state or project artifacts MUST be evaluated as `edit-hyperflow`; a tool that executes a command MUST be evaluated as `shell`. A tool that would grant an approval MUST be refused for the model. Only tools that read state, artifacts, paths, or diagnostics MAY classify as read.

#### Scenario: Approval tool is privileged

- **WHEN** the model invokes a tool that would change an approval
- **THEN** the guard refuses it before the tool runs

#### Scenario: Artifact writer follows the phase rules

- **WHEN** the model calls an artifact-writing tool such as `hf_write_plan` in a phase that does not permit `edit-hyperflow`
- **THEN** the call is refused before the artifact is written

#### Scenario: Command runner follows the phase rules

- **WHEN** the model calls a command-running tool such as `hf_run_tests` in a phase that does not permit `shell`
- **THEN** the call is refused before any command runs

#### Scenario: Ordinary state reads stay allowed

- **WHEN** the model calls a read-only HyperFlow tool such as `hf_read_state`
- **THEN** the call proceeds without an approval prompt

### Requirement: Command classification avoids false positives

A read-only command that merely mentions a deploy or migration word SHALL be classified as a read. Classification MUST inspect the executable, its subcommand, and any script target, not any occurrence of a keyword in the arguments. A command that is not a deployment MUST remain classified by its actual operation rather than being widened to a deploy.

#### Scenario: Searching for the word deploy

- **WHEN** the model runs `rg deploy docs/`
- **THEN** the command is treated as a read and is not refused as a deployment

#### Scenario: Reading a migration document

- **WHEN** the model reads a file whose path contains `migration`
- **THEN** the operation is a read, not a migration

#### Scenario: Container inspection stays read

- **WHEN** the model runs `docker compose ps`, `kubectl get pods`, `helm template`, or `terraform plan`
- **THEN** each command is classified by its read operation and is not refused as a deployment

#### Scenario: Tests and builds are not deploys

- **WHEN** the model runs `npm test` or `npm run build`
- **THEN** the command is not classified as a deployment

#### Scenario: Git history search stays read

- **WHEN** the model runs `git log --grep=deploy`
- **THEN** the command is a read, not a commit or a deployment

### Requirement: Agent posture is enforced, not only documented

The system SHALL parse each packaged and installed agent's permission block and reject any `edit` or `bash` declaration that resolves to `allow`, whether written as a scalar, an inline map, a flow-style permission map, or a block map at any indentation, with or without a trailing comment. `edit` and `bash` MAY be `ask` or `deny`; `read` MAY be `allow`. A permission declaration the parser cannot interpret MUST be rejected rather than ignored. A rejected agent MUST fail the asset check, the install, and the doctor rather than become the effective host rule.

#### Scenario: Shipped agent asks before editing

- **WHEN** the inventory inspects an implementation agent
- **THEN** its `edit` value is `ask` (or `deny` for a read-only agent), and the check passes

#### Scenario: Broader edit declaration is rejected

- **WHEN** an agent file declares `edit: allow`
- **THEN** the asset check fails and names the file and the offending value

#### Scenario: Broader shell declaration is rejected

- **WHEN** an agent file declares `bash: allow` or `bash: { "*": allow }`
- **THEN** the asset check fails and names the file and the offending value

#### Scenario: Flow-style permission map is rejected

- **WHEN** an agent file declares `permission: { edit: allow }` on one line
- **THEN** the asset check fails and names the file and the edit scope

#### Scenario: Indented map is rejected

- **WHEN** an agent file declares a block map under `edit` with an indentation other than two spaces and one scope set to `allow`
- **THEN** the asset check fails and names the file and the scope

#### Scenario: Commented value is rejected

- **WHEN** an agent file declares `edit: allow # temporary` or `bash: "allow" # note`
- **THEN** the asset check fails and names the file and the value

#### Scenario: Unparseable declaration fails closed

- **WHEN** an agent's `permission` block cannot be interpreted for `edit` or `bash`
- **THEN** the asset check fails instead of treating the agent as compliant

#### Scenario: Planted violation proves the check

- **WHEN** a test fixture adds an agent with `edit: allow`
- **THEN** the check fails, so the passing case is meaningful

### Requirement: No writes before initialization

A HyperFlow tool classified as a write or a command execution SHALL NOT run while `.hyperflow/state.json` does not exist. The guard MUST refuse the call, name the initialization command, and create no file. Read-only tools MUST remain available.

#### Scenario: Write before initialization

- **WHEN** the model calls a non-read HyperFlow tool while `.hyperflow/state.json` does not exist
- **THEN** the call is refused, the refusal names the initialization command, and no project file is created

#### Scenario: Read before initialization

- **WHEN** the model calls a read-only HyperFlow tool while `.hyperflow/state.json` does not exist
- **THEN** the call proceeds or reports the missing state, and no file is created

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
