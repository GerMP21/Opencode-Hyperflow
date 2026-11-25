# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
