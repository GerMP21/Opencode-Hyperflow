# advanced-quality Specification

## Purpose

Defines the assurance features that measure whether tests actually constrain behavior: fuzz/property smoke runs over real inputs, behavior-targeted ablation with verified restoration, and a quality score whose categories are traceable to evidence and enforced as verification gates.

## ADDED Requirements

### Requirement: Fuzz inputs are actually executed
A fuzz smoke run SHALL feed the inputs it generates to the project's target under test and SHALL report outcomes obtained by executing those inputs, rather than by re-running the existing test command.

#### Scenario: Generated input reaches the target
- **WHEN** a fuzz smoke run executes
- **THEN** every generated input is passed to the target and its outcome is reported

#### Scenario: Generated input exposes a failure
- **WHEN** an input causes the target to error or violate its property
- **THEN** the run reports a fuzz failure naming that input and the observed outcome

### Requirement: Reproducible fuzz run record
Every fuzz run MUST record the seed it used, the inputs it generated, and the failures it observed, in a form that allows the same inputs to be produced again from the record alone.

#### Scenario: Run is replayed from its record
- **WHEN** a recorded run is repeated with the same seed
- **THEN** the same inputs are generated and the same failures are reported

#### Scenario: Recorded count is executed count
- **WHEN** a run reports how many cases it exercised
- **THEN** that count equals the inputs actually passed to the target

### Requirement: Bounded fuzz modes
Fuzz modes SHALL be bounded, with smoke limited to 100 cases within 60 seconds, targeted to 1000 cases, and deep to 10000 cases, and deep mode MUST require explicit approval before it starts.

#### Scenario: Smoke mode respects its budget
- **WHEN** a smoke run reaches its case or time limit
- **THEN** it stops, reports the cases actually exercised, and declares the run complete rather than continuing unbounded

#### Scenario: Deep mode without approval
- **WHEN** deep mode is requested without explicit approval
- **THEN** the run is refused and the required approval is reported

### Requirement: Ablation targets a behavior
An ablation run SHALL target a named behavior rather than an arbitrary text match, apply one or more mutants that remove or disable that behavior, and record each mutant it applied.

#### Scenario: Behavior resolves to mutants
- **WHEN** an ablation target names a behavior that exists in the selected source
- **THEN** each applied mutant is recorded with the behavior it removed

#### Scenario: Target is not a behavior
- **WHEN** the requested target cannot be resolved to a behavior in supported source
- **THEN** the run is refused with a reason and no file is modified

### Requirement: Per-mutant sensitivity result
For each mutant applied, the run MUST report whether the targeted tests caught the removal, and a mutant whose tests still pass MUST be reported as not caught.

#### Scenario: Mutants are individually classified
- **WHEN** a run applies several mutants and some are caught while others are not
- **THEN** the result lists each mutant with its own caught or not-caught outcome

#### Scenario: All mutants caught
- **WHEN** every applied mutant causes the targeted tests to fail
- **THEN** the run reports the behavior as sensitive

### Requirement: Verified source restoration
The source file MUST be restored to its original bytes after an ablation run, including when the run fails or is interrupted partway, and the restoration MUST be verified before any result is reported.

#### Scenario: Failure partway still restores
- **WHEN** an ablation run fails after applying a mutant
- **THEN** the original source is restored, the restoration is verified, and the failure is reported

#### Scenario: Restoration mismatch is not success
- **WHEN** verification shows the source does not match its original bytes
- **THEN** the run reports the file as unrestored and does not report a successful outcome

### Requirement: Weak sensitivity fails the gate
When tests still pass after a behavior is removed, the result SHALL be reported as weak test sensitivity, the sensitivity gate MUST fail, and that outcome MUST be available to the quality report as an input.

#### Scenario: Surviving mutant is reported as weak
- **WHEN** no targeted test fails after a behavior is removed
- **THEN** the quality report marks weak test sensitivity and the sensitivity gate fails

#### Scenario: Report distinguishes weak from unevidenced
- **WHEN** the quality report is produced for a project with a weak-sensitivity ablation result
- **THEN** the sensitivity category reflects that measured result rather than repeating an unrelated pass flag

### Requirement: Mutation mode is recorded
Each ablation result MUST record which mutation mode produced it, structural mutation of the syntax tree or the string-based patch fallback, and structural mode MUST be limited to supported source types without adding a new dependency.

#### Scenario: Structural mutation on supported source
- **WHEN** the target is source the structural mode supports
- **THEN** the result records structural mutation as the mode used

#### Scenario: Fallback is honest
- **WHEN** the target cannot be handled structurally
- **THEN** the result records the string-based fallback as the mode used, with the reason for falling back

### Requirement: Evidence-linked quality score
Quality scoring SHALL report an overall score with its contributing categories, using the documented category keys, and each category MUST be linked to the evidence that produced it.

#### Scenario: Score names its evidence
- **WHEN** a quality score is requested
- **THEN** the output reports the overall score, each contributing category, and the evidence record behind each category

#### Scenario: Evidence is missing
- **WHEN** a category's evidence does not exist for the project
- **THEN** that category is reported as unevidenced rather than assigned an assumed score

### Requirement: Advanced gates run during verification
Verification SHALL evaluate the fuzz-smoke and ablation-sensitivity gates on every run, apply their configured required and threshold settings, and record each gate's status in the aggregate quality report.

#### Scenario: Gates are evaluated, not skipped
- **WHEN** verification runs on a project with fuzz and ablation evidence
- **THEN** both gate results appear in the quality report with their pass or fail status and the evidence they used

#### Scenario: Missing evidence cannot pass a required gate
- **WHEN** a required gate has no supporting evidence
- **THEN** the gate is reported as not satisfied and the overall verification status reflects it
