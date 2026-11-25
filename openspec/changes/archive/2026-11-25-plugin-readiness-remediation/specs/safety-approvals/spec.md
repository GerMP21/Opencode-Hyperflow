# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: No writes before initialization

A HyperFlow tool classified as a write or a command execution SHALL NOT run while `.hyperflow/state.json` does not exist. The guard MUST refuse the call, name the initialization command, and create no file. Read-only tools MUST remain available.

#### Scenario: Write before initialization

- **WHEN** the model calls a non-read HyperFlow tool while `.hyperflow/state.json` does not exist
- **THEN** the call is refused, the refusal names the initialization command, and no project file is created

#### Scenario: Read before initialization

- **WHEN** the model calls a read-only HyperFlow tool while `.hyperflow/state.json` does not exist
- **THEN** the call proceeds or reports the missing state, and no file is created
