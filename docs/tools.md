# HyperFlow Tools Reference

This page documents the complete set of 37 deterministic tools that HyperFlow exposes to the LLM orchestrator. If you are new to HyperFlow, start with the [Architecture Overview](architecture.md) to understand how commands, agents, and tools fit together. This reference is designed for contributors, advanced users, and anyone who wants to understand exactly what happens under the hood when HyperFlow executes a workflow step.

---

## What Are HyperFlow Tools?

In HyperFlow, a **tool** is a deterministic TypeScript function that performs a concrete action: reading a file, running a test suite, writing a specification, or detecting the technology stack. Tools live as individual files in `.opencode/tools/` inside your project after installation. They are not suggestions or prompts. They are executable code with typed arguments, schema validation, and predictable return values.

The LLM does not guess file contents or hallucinate test results. When the LLM needs to know something that requires filesystem access, process execution, or structured data transformation, it calls a tool. The tool runs, produces a result, and returns that result to the LLM. The LLM then decides what to do next based on the actual output.

This separation of concerns is central to HyperFlow's design:

- The **LLM** handles reasoning, planning, and natural language understanding.
- **Tools** handle deterministic side effects, exact file I/O, and external process execution.
- **Agents** configure the LLM's persona and context for specific domains.
- **Commands** are user-facing slash commands that trigger workflow steps.

Without tools, the LLM would be limited to generating text. With tools, the LLM becomes an orchestrator that can inspect project state, run tests, write artifacts, and enforce quality gates through code it can actually execute.

---

## Tools vs Agents vs Commands

It is easy to conflate these three concepts because they all participate in the same workflow. Here is how they differ.

**Commands** (`/hf-init`, `/hf-plan`, `/hf-verify`) are user-facing triggers. When you type `/hf-plan` in OpenCode, the command template loads from `.opencode/commands/hf-plan.md` and is sent to the LLM as a prompt. The command itself does not execute code. It tells the LLM what the user wants.

**Agents** (`@hyper-conductor`, `@build-engineer`, `@test-strategist`) are LLM configurations. An agent file defines the system prompt, tone, and domain focus for a conversation thread. Agents help the LLM stay in character, but they do not execute code either. They are the "who" and "how" of reasoning.

**Tools** (`hf_write_plan`, `hf_run_tests`, `hf_score_quality`) are the "what" of execution. They are the only component that touches the filesystem, spawns processes, or performs exact computations. The LLM decides which tool to call and with what arguments, but the tool itself runs the logic.

Think of it this way: the command asks a question, the agent shapes the answer, and the tool does the work.

---

## How Tools Are Called

Tool invocation in HyperFlow follows the OpenCode plugin model. Here is the full flow from user input to tool execution.

### 1. User Triggers a Command

The user types `/hf-verify` in the OpenCode interface. OpenCode loads the command template from `.opencode/commands/hf-verify.md`.

### 2. LLM Receives the Prompt

The command template is sent to the LLM along with the current conversation context. The template instructs the LLM to verify the project by running tests, checking coverage, running lint, and scoring quality.

### 3. LLM Decides Which Tools to Call

The LLM examines the available tools registered in the OpenCode plugin system. It sees `hf_run_tests`, `hf_run_coverage`, `hf_run_lint`, `hf_run_typecheck`, and `hf_score_quality`. Based on the command's intent, the LLM constructs tool calls with appropriate arguments.

### 4. Tool File Executes

Each tool file in `.opencode/tools/` is a TypeScript module that exports a default object created by the `tool()` wrapper from `@opencode-ai/plugin`. The wrapper provides schema validation, argument parsing, and result formatting.

Here is the anatomy of a typical tool file:

```typescript
import { tool } from "@opencode-ai/plugin";
import { hf_run_tests } from "opencode-hyperflow/dist/tools/testing.js";

export default tool({
  description: "Execute tests for the project or a specific task...",
  args: {
    targetDir: tool.schema.string().describe("Target directory containing the project"),
    command: tool.schema.string().optional().describe("Test command to run"),
    taskId: tool.schema.string().optional().describe("Optional task ID"),
  },
  async execute(args, context) {
    const result = await hf_run_tests({
      targetDir: args.targetDir,
      command: args.command,
      taskId: args.taskId,
    });

    return {
      success: result.passed,
      passed: result.passed,
      exitCode: result.exitCode,
      summary: result.summary,
      failures: result.failures,
      duration: result.duration,
    };
  },
});
```

The `tool()` wrapper handles:

- **Schema validation**: Arguments are validated against the declared schema before `execute` runs.
- **Context injection**: The `context` object provides access to the worktree path and other OpenCode runtime information.
- **Result serialization**: The return value is serialized and sent back to the LLM.

### 5. Results Return to the LLM

After the tool executes, its return value is sent back to the LLM as structured data. The LLM reads the `success` flag, the `summary`, and any failure details. It then decides whether to call another tool, ask the user for clarification, or report the final result.

### 6. User Sees the Synthesized Response

The LLM formats the tool results into a human-readable message. The user sees something like "All tests passed (42/42). Coverage is 87%. No lint errors."

---

## Quick Reference: All 37 Tools

The following table lists every HyperFlow tool, grouped by category. Use this as a quick lookup. Detailed documentation for each category follows in the next sections.

### Stack and State

| Tool | Key Arguments | Creates / Returns | Used By |
|------|-------------|-------------------|---------|
| `hf_detect_stack` | `targetDir` | Stack detection report (languages, frameworks, package manager, test runners, linters, typechecker, CI, evidence, questions) | `/hf-init`, `@hyper-conductor` |
| `hf_prompt_for_stack` | `targetDir`, `language`, `runtime`, `packageManager`, plus optional framework and database fields | Updated `.hyperflow/state.json` with user-provided stack | `/hf-init` when auto-detection fails |
| `hf_read_state` | `targetDir` | Current workflow state from `.hyperflow/state.json` | Most commands and agents |
| `hf_write_state` | `targetDir`, optional `phase`, `currentTaskId`, `activePlanId`, `stackStatus` | Updated state with selective field changes | State transitions across all phases |

### PRD Ingestion

| Tool | Key Arguments | Creates / Returns | Used By |
|------|-------------|-------------------|---------|
| `hf_ingest_prd` | `prdPath`, `targetDir`, optional `allowExternalPrd` | PRD index, section summary, parsed sections | `/hf-load-prd`, `@prd-ingestor` |
| `hf_atomize_prd` | `targetDir`, `sourcePath`, `sourceRelativePath`, `raw`, `sections` | Atomic specs, questions, decisions with IDs | `/hf-load-prd`, `@spec-architect` |

### Specifications

| Tool | Key Arguments | Creates / Returns | Used By |
|------|-------------|-------------------|---------|
| `hf_write_atomic_spec` | `targetDir`, `title`, optional `type`, `source`, `acceptanceCriteria`, `edgeCases`, `relatedQuestions`, `relatedDecisions`, `body` | `SPEC-XXXX.md` file in `.hyperflow/specs/` | `/hf-spec`, `@spec-architect` |
| `hf_write_atomic_question` | `targetDir`, `title`, optional `reason`, `blocks`, `body` | `Q-XXXX.md` file in `.hyperflow/questions/` | `/hf-clarify`, `@spec-architect` |
| `hf_write_atomic_decision` | `targetDir`, `title`, optional `context`, `decision`, `consequences`, `relatedSpecs`, `resolvedQuestions`, `body` | `DEC-XXXX.md` file in `.hyperflow/decisions/` | `/hf-clarify`, `@spec-architect` |
| `hf_resolve_question` | `targetDir`, `questionId`, `decision`, optional `context`, `consequences` | New decision file, updated linked specs | `/hf-clarify` |
| `hf_validate_specs` | `targetDir` | Validation report with errors, warnings, spec count | `/hf-spec`, `@spec-architect` |

### Planning

| Tool | Key Arguments | Creates / Returns | Used By |
|------|-------------|-------------------|---------|
| `hf_write_plan` | `targetDir`, optional `title`, `feedback`, `relatedDecisionIds` | `PLAN-XXXX.md` file in `.hyperflow/plans/` | `/hf-plan`, `@planning-master` |
| `hf_validate_plan` | `targetDir`, `planId` | Coverage report, errors, warnings, unmapped specs | `/hf-plan`, `@planning-master` |
| `hf_activate_plan` | `targetDir`, `planId` | Activated plan reference, state updated to `PLAN_CONFIRMED` | `/hf-plan`, `/hf-replan` |

### Tasks

| Tool | Key Arguments | Creates / Returns | Used By |
|------|-------------|-------------------|---------|
| `hf_write_tasks` | `targetDir`, optional `planId` | `tasks.json` with dependency graph, parallelization hints | `/hf-tasks`, `@task-slicer` |
| `hf_next_task` | `targetDir` | Next ready task with ID, title, priority, spec IDs | `/hf-next`, `/hf-implement`, `/hf-loop` |

### Testing

| Tool | Key Arguments | Creates / Returns | Used By |
|------|-------------|-------------------|---------|
| `hf_select_tests` | `targetDir` | Test framework, command, config path, dependencies, coverage/typecheck/lint commands | `/hf-testmap`, `@test-strategist` |
| `hf_generate_test_command` | `targetDir`, optional `taskId` | Generated test command with reasoning | `/hf-implement`, `@build-engineer` |
| `hf_run_tests` | `targetDir`, optional `command`, `taskId` | Test results (passed, exit code, summary, failures, duration) | `/hf-verify`, `/hf-implement`, `@build-engineer` |
| `hf_run_lint` | `targetDir` | Lint results (passed, exit code, output, summary) | `/hf-verify`, `@review-sentinel` |
| `hf_run_typecheck` | `targetDir` | Typecheck results (passed, exit code, output, summary) | `/hf-verify`, `@build-engineer` |
| `hf_run_coverage` | `targetDir` | Coverage results (passed, exit code, output, summary) | `/hf-verify`, `@test-strategist` |
| `hf_run_bdd` | `targetDir`, optional `featurePath` | BDD scenario results (passed, scenarios, failures, summary) | `/hf-verify`, `@test-strategist` |
| `hf_run_fuzz` | `targetDir`, optional `mode`, `duration` | Fuzz report (passed, runs, failures, duration, summary) | `/hf-fuzz`, `@test-strategist` |
| `hf_run_ablation` | `targetDir`, optional `testCommand`, `maxMutations` | Ablation sensitivity report (mutations, caught, missed, sensitivity) | `/hf-ablate`, `@ablation-analyst` |
| `hf_parse_failures` | `log`, optional `maxSummaryLines` | Compressed failure summary with likely cause and suggested fix | All testing and verification tools |

### Quality

| Tool | Key Arguments | Creates / Returns | Used By |
|------|-------------|-------------------|---------|
| `hf_score_quality` | `targetDir`, optional `weights` | Overall score, grade, breakdown, recommendations | `/hf-verify`, `@review-sentinel` |
| `hf_detect_spec_drift` | `targetDir` | Drift items, unmapped files, orphaned specs | `/hf-verify`, `@review-sentinel` |
| `hf_detect_behavior_drift` | `targetDir`, optional `baselinePath` | Drift items, new behaviors, missing behaviors | `/hf-verify`, `@ablation-analyst` |
| `hf_verify_project` | `targetDir`, optional `gates` | Comprehensive gate results and summary | `/hf-verify` |

### Security

| Tool | Key Arguments | Creates / Returns | Used By |
|------|-------------|-------------------|---------|
| `hf_security_audit` | `targetDir`, optional `paths` | Security findings, summary, pass/fail status | `/hf-verify`, `@security-auditor` |

### Implementation

| Tool | Key Arguments | Creates / Returns | Used By |
|------|-------------|-------------------|---------|
| `hf_implement_task` | `targetDir`, `taskId`, optional `strategy`, `maxRepairAttempts` | Implementation result (completed, blocked, repair attempts, files modified) | `/hf-implement`, `/hf-loop`, `@build-engineer` |
| `hf_write_bdd` | `targetDir`, `specId`, optional `framework` | `.feature` file with Given/When/Then scenarios | `/hf-testmap`, `@test-strategist` |

### Release

| Tool | Key Arguments | Creates / Returns | Used By |
|------|-------------|-------------------|---------|
| `hf_generate_ci` | `targetDir`, `provider`, optional `workflow` | CI configuration file (GitHub Actions, GitLab CI, etc.) | `/hf-ship` |
| `hf_generate_release_notes` | `targetDir`, `version`, optional `since` | Release notes with changelog | `/hf-ship` |
| `hf_handoff` | `targetDir`, optional `includeVerification`, `format` | `handoff.md` with project summary | `/hf-handoff` |
| `hf_compact_context` | `targetDir`, optional `includeHistory`, `maxSize` | Compact context bundle for session continuation | `/hf-handoff`, `@context-steward` |

---

## Stack and State Tools

These four tools manage the foundation of every HyperFlow workflow: understanding what kind of project you are working with, and tracking where you are in the workflow.

### `hf_detect_stack`

**Purpose**: Automatically determine the technology stack of a project by inspecting files, configuration, and directory structure.

**What it reads**: The project directory (`targetDir`). It scans for `package.json`, `Cargo.toml`, `go.mod`, `requirements.txt`, `pom.xml`, and other stack indicators.

**What it returns**: A structured report containing:

- `status`: `"detected"` or `"unknown"`
- `languages`: Array of detected programming languages
- `frameworks`: Array of detected frameworks
- `packageManager`: The package manager or build tool
- `testRunners`: Detected test frameworks
- `linters`: Tools matching `/eslint|lint/i`
- `typecheck`: Tool matching `/typescript|typecheck|tsc/i`, or `null`
- `ci`: Always `null` at detection time (configured later)
- `requiresUserStackInput`: `true` when status is `"unknown"`
- `evidence`: What files led to each conclusion
- `questions`: Follow-up questions for ambiguous stacks

**Used by**: `/hf-init` command, `@hyper-conductor` agent.

**Example return value**:

```json
{
  "status": "detected",
  "languages": ["TypeScript"],
  "frameworks": ["Node.js", "Express"],
  "packageManager": "npm",
  "testRunners": ["vitest"],
  "linters": ["eslint"],
  "typecheck": "tsc",
  "ci": null,
  "requiresUserStackInput": false,
  "evidence": { "package.json": "dependencies include express" },
  "questions": []
}
```

### `hf_prompt_for_stack`

**Purpose**: Record user-provided stack information when automatic detection fails or returns ambiguous results.

**What it reads**: Existing `.hyperflow/state.json` to preserve current workflow state.

**What it writes**: A complete state object with the user-provided stack details saved into `.hyperflow/state.json`.

**Key arguments**:

- `targetDir`: Project directory
- `language`: Primary language (required)
- `runtime`: Primary runtime or platform (required)
- `packageManager`: Package manager or build tool (required)
- `backendFramework`, `frontendFramework`, `database`, `apiStyle`, `deploymentTarget`, `testingPreference`: All optional

**What it returns**: Confirmation that the stack was saved, including the new phase (`STACK_SELECTED`) and stack status (`"selected"`).

**Used by**: `/hf-init` when `hf_detect_stack` returns `requiresUserStackInput: true`.

**Important**: This tool constructs a full state object from scratch if none exists, initializing all required fields including `approvals`, `artifactCounters`, and `metrics`. It preserves existing state values when updating.

### `hf_read_state`

**Purpose**: Read the current HyperFlow workflow state from `.hyperflow/state.json`.

**What it reads**: `.hyperflow/state.json` in the target directory.

**What it returns**: The complete state object, or `null` if the state file does not exist.

**Used by**: Nearly every command and agent. Before making decisions, the LLM reads state to know the current phase, active plan, current task, and stack status.

**State shape**: The state includes `version`, `phase`, `createdAt`, `updatedAt`, `project` (name, root, languages, frameworks, packageManager, ci, stackStatus), `activePlanId`, `currentTaskId`, `approvals`, `artifactCounters`, `gates`, and `metrics`.

### `hf_write_state`

**Purpose**: Update selected fields in `.hyperflow/state.json` while preserving all other state data.

**What it reads**: The existing state file.

**What it writes**: The updated state file with only the specified fields changed.

**Key arguments**:

- `targetDir`: Project directory
- `phase`: One of 19 workflow phases (optional)
- `currentTaskId`: Task ID like `TASK-0001` (optional)
- `activePlanId`: Plan ID like `PLAN-0001` (optional)
- `stackStatus`: `"unknown"`, `"detected"`, or `"selected"` (optional)

**What it returns**: The updated phase, timestamp, current task ID, active plan ID, and stack status.

**Error handling**: If the state file does not exist, it returns an error message: "HyperFlow state is not initialized. Run /hf-init first."

**Used by**: State transitions across all workflow phases. Every command that advances the workflow uses this tool.

---

## PRD Ingestion Tools

Product Requirement Documents (PRDs) are the starting point for many HyperFlow workflows. These two tools convert a raw markdown PRD into structured, traceable artifacts.

### `hf_ingest_prd`

**Purpose**: Parse a PRD markdown file into structured sections and create a PRD index for traceability.

**What it reads**: The PRD markdown file at `prdPath`.

**What it creates**: A PRD summary and index in `.hyperflow/prd/`.

**Key arguments**:

- `prdPath`: Path to the PRD markdown file
- `targetDir`: Target directory for HyperFlow artifacts
- `allowExternalPrd`: Whether to allow PRDs outside the project (default: `false`)

**What it returns**:

- `success`: Boolean
- `sourcePath`: Absolute path to the source PRD
- `sections`: Number of sections parsed
- `summaryPath`: Path to the generated summary
- `indexPath`: Path to the generated index

**Used by**: `/hf-load-prd` command, `@prd-ingestor` agent.

**Traceability**: The index created by this tool links every section back to the original PRD, so specifications created later can reference their source.

### `hf_atomize_prd`

**Purpose**: Break an ingested PRD into atomic artifacts: specifications, questions, and decisions.

**What it reads**: The parsed PRD sections from `hf_ingest_prd`.

**What it creates**: Individual markdown files in `.hyperflow/specs/`, `.hyperflow/questions/`, and `.hyperflow/decisions/`.

**Key arguments**:

- `targetDir`: Target directory containing the ingested PRD
- `sourcePath`: Absolute path to the original PRD file
- `sourceRelativePath`: Relative path from project root to PRD
- `raw`: Raw PRD content
- `sections`: Parsed PRD sections (array of objects with `id`, `title`, `level`, `content`, `source`)

**What it returns**:

- `success`: Boolean
- `specsCreated`: Number of specifications created
- `questionsCreated`: Number of questions created
- `decisionsCreated`: Number of decisions created
- `specIds`, `questionIds`, `decisionIds`: Arrays of generated IDs
- `validation`: Validation results for the atomization

**Used by**: `/hf-load-prd` command, `@spec-architect` agent.

**Atomization strategy**: The tool analyzes each PRD section and decides whether it represents a spec (something to build), a question (something ambiguous), or a decision (something already resolved). Each artifact gets a unique ID and frontmatter linking it back to the source PRD section.

---

## Specification Tools

Specifications are the atomic building blocks of HyperFlow planning. These tools create, validate, and resolve the artifacts that live in `.hyperflow/specs/`, `.hyperflow/questions/`, and `.hyperflow/decisions/`.

### `hf_write_atomic_spec`

**Purpose**: Create a single atomic specification file with proper frontmatter and traceability.

**What it creates**: A `SPEC-XXXX.md` file in `.hyperflow/specs/`.

**Key arguments**:

- `targetDir`: Target directory for artifacts
- `title`: Specification title (required)
- `type`: One of `feature`, `bugfix`, `refactor`, `constraint`, `non_goal`, `quality` (optional)
- `source`: Source reference like `prd.md#section-id` (optional)
- `acceptanceCriteria`: Array of acceptance criteria strings (optional)
- `edgeCases`: Array of edge case descriptions (optional)
- `relatedQuestions`: IDs of related questions (optional)
- `relatedDecisions`: IDs of related decisions (optional)
- `body`: Full specification body content (optional)

**What it returns**:

- `success`: Boolean
- `id`: Generated spec ID (e.g., `SPEC-0001`)
- `path`: File path to the created spec
- `title`: The spec title

**Used by**: `/hf-spec` command, `@spec-architect` agent.

**Frontmatter**: Each spec file includes YAML frontmatter with `id`, `title`, `type`, `source`, `createdAt`, `status`, and related artifact IDs.

### `hf_write_atomic_question`

**Purpose**: Create an atomic question file to track ambiguities that block planning or implementation.

**What it creates**: A `Q-XXXX.md` file in `.hyperflow/questions/`.

**Key arguments**:

- `targetDir`: Target directory for artifacts
- `title`: Question title (required)
- `reason`: Why this question matters (optional)
- `blocks`: IDs of artifacts this question blocks (optional)
- `body`: Full question description (optional)

**What it returns**:

- `success`: Boolean
- `id`: Generated question ID (e.g., `Q-0001`)
- `path`: File path to the created question
- `title`: The question title

**Used by**: `/hf-clarify` command, `@spec-architect` agent.

**Blocking semantics**: Questions can explicitly block specifications. The workflow kernel prevents phase transitions (like moving from `SPEC_DRAFTED` to `PLAN_DRAFTED`) while blocked questions exist.

### `hf_write_atomic_decision`

**Purpose**: Create an atomic decision file to record explicit product or technology choices.

**What it creates**: A `DEC-XXXX.md` file in `.hyperflow/decisions/`.

**Key arguments**:

- `targetDir`: Target directory for artifacts
- `title`: Decision title (required)
- `context`: What led to this decision (optional)
- `decision`: What was decided (optional)
- `consequences`: Array of consequence descriptions (optional)
- `relatedSpecs`: IDs of related specifications (optional)
- `resolvedQuestions`: IDs of questions this decision resolves (optional)
- `body`: Full decision description (optional)

**What it returns**:

- `success`: Boolean
- `id`: Generated decision ID (e.g., `DEC-0001`)
- `path`: File path to the created decision
- `title`: The decision title

**Used by**: `/hf-clarify` command, `@spec-architect` agent.

### `hf_resolve_question`

**Purpose**: Convert an open question into an accepted decision.

**What it reads**: The question file (`Q-XXXX.md`) and any linked specifications.

**What it creates**: A new decision file and updates linked specifications to reference the resolution.

**Key arguments**:

- `targetDir`: Target directory containing artifacts
- `questionId`: Question ID to resolve (e.g., `Q-0001`)
- `decision`: The decision text that resolves the question
- `context`: Additional context (optional)
- `consequences`: Consequences of the decision (optional)

**What it returns**:

- `success`: Boolean
- `questionId`: The resolved question ID
- `decisionId`: The new decision ID
- `decisionPath`: Path to the new decision file
- `linkedSpecs`: IDs of specifications that were updated

**Used by**: `/hf-clarify` command.

**Workflow impact**: Resolving a question may unblock specifications and allow the workflow to advance to planning.

### `hf_validate_specs`

**Purpose**: Check all specifications in `.hyperflow/specs/` for completeness and correctness.

**What it reads**: All `SPEC-*.md` files in `.hyperflow/specs/`.

**What it returns**:

- `success` / `valid`: Boolean indicating whether all specs pass validation
- `errors`: Array of error descriptions
- `warnings`: Array of warning descriptions
- `specCount`: Number of specifications checked

**Validation checks**: Required fields, testability (acceptance criteria present), proper formatting, valid frontmatter, and traceability links.

**Used by**: `/hf-spec` command, `@spec-architect` agent.

---

## Planning Tools

Once specifications are confirmed, planning tools map them to implementation tasks.

### `hf_write_plan`

**Purpose**: Generate a technical plan from confirmed specifications.

**What it reads**: All confirmed specs, decisions, and the current state.

**What it creates**: A `PLAN-XXXX.md` file in `.hyperflow/plans/`.

**Key arguments**:

- `targetDir`: Target directory containing artifacts
- `title`: Plan title (optional)
- `feedback`: Feedback from a previous plan iteration, used for replanning (optional)
- `relatedDecisionIds`: IDs of decisions that inform this plan (optional)

**What it returns**:

- `success`: Boolean (based on validation)
- `planId`: Generated plan ID (e.g., `PLAN-0001`)
- `path`: File path to the created plan
- `validation`: Validation results

**Used by**: `/hf-plan` command, `@planning-master` agent.

**Plan content**: The plan maps each specification to implementation tasks, identifies dependencies, estimates complexity, and defines the order of work.

### `hf_validate_plan`

**Purpose**: Validate a plan for coverage, consistency, and feasibility.

**What it reads**: The plan file and all linked specifications.

**What it returns**:

- `success` / `valid`: Boolean
- `coverage`: Coverage metrics (specs mapped to tasks)
- `errors`: Array of error descriptions
- `warnings`: Array of warning descriptions
- `unmappedSpecs`: IDs of specifications not covered by any task

**Validation checks**: Every spec must be mapped to at least one task. No orphaned tasks should exist. Dependencies must form a valid DAG.

**Used by**: `/hf-plan` command, `@planning-master` agent.

### `hf_activate_plan`

**Purpose**: Make a plan version the current working plan.

**What it reads**: The plan file and current state.

**What it writes**: Updates state to `PLAN_CONFIRMED` and sets `activePlanId`.

**Key arguments**:

- `targetDir`: Target directory containing artifacts
- `planId`: Plan ID to activate

**What it returns**:

- `success` / `activated`: Boolean
- `planId`: The activated plan ID
- `previousPlanId`: The previously active plan, if any
- `activePlanPath`: Path to the activated plan file
- `validation`: Validation results

**Used by**: `/hf-plan` and `/hf-replan` commands.

**Immutability**: Once activated, the plan file itself is not modified. Replanning creates a new `PLAN-XXXX.md` file and activates it instead.

---

## Task Tools

Task tools bridge planning and implementation by creating an executable dependency graph.

### `hf_write_tasks`

**Purpose**: Generate a task dependency graph from the active plan.

**What it reads**: The active plan and all linked specifications.

**What it creates**: A `tasks.json` file with parallelization hints and dependency chains.

**Key arguments**:

- `targetDir`: Target directory containing artifacts
- `planId`: Plan ID to generate tasks from (uses active plan if not specified)

**What it returns**:

- `success`: Boolean
- `taskCount`: Total number of tasks
- `tasks`: Array of task summaries (`id`, `title`, `status`)
- `readyCount`: Number of tasks with no unmet dependencies
- `blockedCount`: Number of tasks blocked by dependencies

**Task statuses**: `ready` (can start), `blocked` (dependencies pending), `in_progress`, `completed`, `failed`.

**Used by**: `/hf-tasks` command, `@task-slicer` agent.

### `hf_next_task`

**Purpose**: Select the highest-priority ready task for implementation.

**What it reads**: `tasks.json` and the current state.

**What it returns**:

- `success`: Boolean
- `taskId`: The selected task ID
- `title`: Task title
- `priority`: Task priority
- `specIds`: Related specification IDs
- `notes`: Context and acceptance criteria for the task

If no ready tasks exist, it returns `success: false` with a message explaining why (all complete or all blocked).

**Used by**: `/hf-next`, `/hf-implement`, `/hf-loop` commands, `@build-engineer` agent.

**Selection algorithm**: Tasks are sorted by priority and dependency depth. The first ready task with the highest priority is returned.

---

## Testing Tools

Testing is one of the largest tool categories because HyperFlow enforces quality at multiple levels. These tools handle everything from framework selection to fuzz testing.

### `hf_select_tests`

**Purpose**: Detect the appropriate test framework and libraries for the project stack.

**What it reads**: The project directory to determine stack.

**What it returns**:

- `success` / `ok`: Boolean
- `framework`: Selected test framework name
- `command`: Test command to run
- `configPath`: Path to test configuration file
- `dependencies`: Required test dependencies
- `coverageCommand`: Command for coverage analysis
- `typecheckCommand`: Command for type checking
- `lintCommand`: Command for linting

**Used by**: `/hf-testmap` command, `@test-strategist` agent.

**Auto-detection**: The tool inspects `package.json`, existing config files, and source file patterns to determine whether to use Vitest, Jest, Mocha, pytest, Go test, Cargo test, or another framework.

### `hf_generate_test_command`

**Purpose**: Build a test command tailored to a specific task or the entire project.

**What it reads**: Project stack and optionally a task definition.

**Key arguments**:

- `targetDir`: Project directory
- `taskId`: Optional task ID for task-specific command generation

**What it returns**:

- `success` / `ok`: Boolean
- `command`: The generated test command
- `reason`: Explanation of why this command was chosen

**Used by**: `/hf-implement` command, `@build-engineer` agent.

### `hf_run_tests`

**Purpose**: Execute the test suite and capture results.

**What it runs**: The project's tests, either auto-detected or specified by `command`.

**Key arguments**:

- `targetDir`: Project directory
- `command`: Optional test command override
- `taskId`: Optional task ID to associate results with

**What it returns**:

- `success` / `passed`: Boolean
- `exitCode`: Process exit code
- `summary`: Human-readable summary
- `failures`: Array of failure details
- `duration`: Test execution time in milliseconds

**Used by**: `/hf-verify`, `/hf-implement` commands, `@build-engineer` agent.

**Verification logging**: Results are recorded in `.hyperflow/verification/` for traceability.

### `hf_run_lint`

**Purpose**: Run the project's linter.

**What it runs**: Auto-detected lint command (e.g., `eslint`, `flake8`, `gofmt`).

**What it returns**:

- `success` / `passed`: Boolean
- `exitCode`: Process exit code
- `output`: Raw linter output
- `summary`: Condensed summary

**Used by**: `/hf-verify` command, `@review-sentinel` agent.

### `hf_run_typecheck`

**Purpose**: Run TypeScript type checking.

**What it runs**: Auto-detected typecheck command (e.g., `tsc --noEmit`).

**What it returns**:

- `success` / `passed`: Boolean
- `exitCode`: Process exit code
- `output`: Raw typechecker output
- `summary`: Condensed summary

**Used by**: `/hf-verify` command, `@build-engineer` agent.

### `hf_run_coverage`

**Purpose**: Run test coverage analysis.

**What it runs**: Auto-detected coverage command.

**What it returns**:

- `success` / `passed`: Boolean
- `exitCode`: Process exit code
- `output`: Raw coverage output
- `summary`: Condensed summary

**Used by**: `/hf-verify` command, `@test-strategist` agent.

### `hf_run_bdd`

**Purpose**: Execute BDD feature files.

**What it runs**: BDD scenarios from `.feature` files.

**Key arguments**:

- `targetDir`: Project directory
- `featurePath`: Optional specific feature file to run

**What it returns**:

- `success` / `passed`: Boolean
- `scenarios`: Array of scenario results
- `failures`: Array of failed scenarios
- `summary`: Human-readable summary

**Used by**: `/hf-verify` command, `@test-strategist` agent.

### `hf_run_fuzz`

**Purpose**: Run fuzz testing including property-based tests and smoke tests.

**What it runs**: Fuzz tests with configurable mode and duration.

**Key arguments**:

- `targetDir`: Project directory
- `mode`: `"smoke"`, `"property"`, or `"targeted"` (optional)
- `duration`: Duration in seconds (default: 60)

**What it returns**:

- `success` / `passed`: Boolean
- `runs`: Number of fuzz runs executed
- `failures`: Array of fuzz failures
- `duration`: Actual execution time
- `summary`: Human-readable summary

**Used by**: `/hf-fuzz` command, `@test-strategist` agent.

### `hf_run_ablation`

**Purpose**: Run ablation testing to measure test suite sensitivity.

**What it does**: Mutates code in small ways and checks whether the test suite catches the mutation. If tests pass on mutated code, the tests are too weak.

**Key arguments**:

- `targetDir`: Project directory
- `testCommand`: Optional test command override
- `maxMutations`: Maximum mutations to try (default: 10)

**What it returns**:

- `success` / `completed`: Boolean
- `mutations`: Total mutations attempted
- `caught`: Mutations caught by tests
- `missed`: Mutations not caught by tests
- `sensitivity`: Sensitivity score (caught / mutations)
- `summary`: Human-readable summary

**Used by**: `/hf-ablate` command, `@ablation-analyst` agent.

### `hf_parse_failures`

**Purpose**: Compress raw failure logs into a concise, actionable summary.

**What it reads**: Raw log text (from any test, lint, typecheck, or verification tool).

**Key arguments**:

- `log`: Raw failure log text
- `maxSummaryLines`: Maximum lines in compressed output (default: 20)

**What it returns**:

- `failingCommand`: The command that failed, if detectable
- `failingFiles`: Array of file paths mentioned in errors
- `failingAssertions`: Array of assertion failure lines
- `likelyCause`: Inferred cause category (missing module, syntax error, type error, timeout, assertion mismatch, lint failure, coverage failure, or unclear)
- `suggestedFix`: Actionable suggestion based on the likely cause
- `compressedLog`: Filtered relevant lines from the original log

**Used by**: All testing and verification tools, `@build-engineer`, `@review-sentinel` agents.

**Heuristics**: The tool uses regex patterns to extract file paths, identify assertion lines, and infer the likely cause from common error signatures. It supports output from npm, pnpm, yarn, bun, Vitest, Jest, pytest, Go test, Cargo test, tsc, and ESLint.

---

## Quality Tools

Quality tools assess the health of the project beyond simple pass/fail test results.

### `hf_score_quality`

**Purpose**: Compute an overall quality score from multiple quality gates.

**What it reads**: Test results, coverage reports, lint results, typecheck results, spec coverage, and behavior stability metrics.

**Key arguments**:

- `targetDir`: Project directory
- `weights`: Optional weight object for `testCoverage`, `typeSafety`, `lintQuality`, `specCoverage`, `behaviorStability`

**What it returns**:

- `success`: Boolean
- `overallScore`: Numeric score (typically 0-100)
- `grade`: Letter grade (A, B, C, D, F)
- `breakdown`: Per-metric scores
- `recommendations`: Suggested improvements

**Used by**: `/hf-verify` command, `@review-sentinel` agent.

### `hf_detect_spec_drift`

**Purpose**: Find gaps between specifications and implementation.

**What it reads**: All specs in `.hyperflow/specs/` and the project source files.

**What it returns**:

- `success`: Boolean
- `driftDetected`: Boolean
- `driftItems`: Array of specific drift instances
- `unmappedFiles`: Source files with no corresponding spec
- `orphanedSpecs`: Specifications with no corresponding implementation

**Used by**: `/hf-verify` command, `@review-sentinel` agent.

### `hf_detect_behavior_drift`

**Purpose**: Identify unexpected behavior changes by comparing current test results with a stored baseline.

**What it reads**: Current test results and the baseline stored in `.hyperflow/verification/`.

**Key arguments**:

- `targetDir`: Project directory
- `baselinePath`: Optional path to baseline results

**What it returns**:

- `success`: Boolean
- `driftDetected`: Boolean
- `driftItems`: Array of behavior changes
- `newBehaviors`: Tests that now pass but previously failed
- `missingBehaviors`: Tests that now fail but previously passed

**Used by**: `/hf-verify` command, `@ablation-analyst` agent.

### `hf_verify_project`

**Purpose**: Run comprehensive project verification.

**What it does**: Orchestrates tests, coverage, lint, typecheck, and quality gates into a single verification pass.

**Key arguments**:

- `targetDir`: Project directory
- `gates`: Optional array of specific gates to run (runs all if omitted)

**What it returns**:

- `success` / `passed`: Boolean
- `gateResults`: Per-gate results
- `summary`: Human-readable summary

**Used by**: `/hf-verify` command.

---

## Security Tools

### `hf_security_audit`

**Purpose**: Scan the project for security issues.

**What it scans**: Secrets, dangerous patterns, known vulnerabilities, and suspicious code constructs.

**Key arguments**:

- `targetDir`: Project directory
- `paths`: Optional array of specific paths to scan

**What it returns**:

- `success` / `passed`: Boolean
- `findings`: Array of security findings with severity
- `summary`: Human-readable summary

**Used by**: `/hf-verify` command, `@security-auditor` agent.

**Checks include**: Hardcoded secrets, unsafe eval usage, SQL injection patterns, insecure dependencies, and more.

---

## Implementation Tools

These tools guide the actual coding phase, enforcing TDD discipline and generating behavior-driven test scenarios.

### `hf_implement_task`

**Purpose**: Execute implementation for a single task following the TDD red-green-refactor cycle.

**What it does**: Runs tests, applies minimal changes to make them pass, and repeats up to a repair cap.

**Key arguments**:

- `targetDir`: Project directory
- `taskId`: Task ID to implement (e.g., `TASK-0001`)
- `strategy`: `"tdd"`, `"minimal"`, or `"scaffold"` (default: `"tdd"`)
- `maxRepairAttempts`: Maximum repair loops before blocking (default: 3)

**What it returns**:

- `success` / `completed`: Boolean
- `blocked`: Whether the task was blocked after max repairs
- `repairAttempts`: Number of repair loops executed
- `testResults`: Final test results
- `filesModified`: Array of modified file paths
- `notes`: Implementation notes

**Used by**: `/hf-implement`, `/hf-loop` commands, `@build-engineer` agent.

**TDD enforcement**: The tool requires failing tests before implementation. If tests already pass, it may generate new tests first. The repair cap prevents infinite loops when a task cannot be completed.

### `hf_write_bdd`

**Purpose**: Generate BDD scenario files from specifications.

**What it reads**: The specification file identified by `specId`.

**What it creates**: A `.feature` file with Given/When/Then scenarios.

**Key arguments**:

- `targetDir`: Project directory
- `specId`: Specification ID to generate scenarios for
- `framework`: `"cucumber"`, `"behave"`, `"gauge"`, or `"custom"` (default: auto-detect)

**What it returns**:

- `success`: Boolean
- `featurePath`: Path to the created feature file
- `scenarios`: Array of scenario names
- `framework`: Target BDD framework

**Used by**: `/hf-testmap` command, `@test-strategist` agent.

---

## Release Tools

Release tools handle the final phase of the workflow: generating CI configuration, release notes, and handoff documents.

### `hf_generate_ci`

**Purpose**: Create CI/CD workflow files.

**What it creates**: CI configuration for the selected provider.

**Key arguments**:

- `targetDir`: Project directory
- `provider`: `"github"`, `"gitlab"`, `"circleci"`, or `"travis"`
- `workflow`: `"test"`, `"build"`, `"deploy"`, or `"full"` (default: `"full"`)

**What it returns**:

- `success`: Boolean
- `provider`: Selected CI provider
- `configPath`: Path to the generated config file
- `content`: The generated configuration content

**Used by**: `/hf-ship` command.

### `hf_generate_release_notes`

**Purpose**: Generate release notes from completed work.

**What it reads**: Completed tasks, git history, and PR information.

**Key arguments**:

- `targetDir`: Project directory
- `version`: Version number for the release
- `since`: Git ref or date to include changes since (default: last tag)

**What it returns**:

- `success`: Boolean
- `version`: The release version
- `releasePath`: Path to the generated release notes
- `content`: The release notes content

**Used by**: `/hf-ship` command.

### `hf_handoff`

**Purpose**: Generate a handoff document for team transitions or session continuation.

**What it reads**: Current state, completed tasks, open items, and verification evidence.

**What it creates**: A `handoff.md` file in `.hyperflow/`.

**Key arguments**:

- `targetDir`: Project directory
- `includeVerification`: Whether to include verification evidence (default: `true`)
- `format`: `"markdown"` or `"json"` (default: `"markdown"`)

**What it returns**:

- `success`: Boolean
- `handoffPath`: Path to the generated handoff file
- `content`: The handoff document content
- `summary`: Brief summary

**Used by**: `/hf-handoff` command.

### `hf_compact_context`

**Purpose**: Build a compact context bundle for session handoff or continuation.

**What it reads**: Current state, recent tasks, and key decisions.

**Key arguments**:

- `targetDir`: Project directory
- `includeHistory`: Whether to include full task history (default: `false`)
- `maxSize`: Maximum context size in tokens or characters (default: 4000)

**What it returns**:

- `success`: Boolean
- `context`: The compact context string
- `size`: Actual size of the context
- `phase`: Current workflow phase
- `activeTasks`: Currently active tasks
- `recentDecisions`: Recent decisions

**Used by**: `/hf-handoff` command, `@context-steward` agent.

**Context budgeting**: The tool truncates or summarizes content to stay within `maxSize`, prioritizing the most recent and highest-priority information.

---

## Tool Error Handling and Return Types

Every HyperFlow tool follows a consistent return type convention that makes it easy for the LLM to interpret results without parsing free-form text.

### The `success` Field

Nearly every tool returns a `success` boolean as the primary indicator. When `success` is `true`, the operation completed as expected. When `false`, something went wrong or the operation did not achieve its goal.

Tools that wrap external processes (like `hf_run_tests`) often alias `success` to a domain-specific field:

- `hf_run_tests` returns `passed` alongside `success`
- `hf_run_lint` returns `passed` alongside `success`
- `hf_validate_plan` returns `valid` alongside `success`

This redundancy helps the LLM understand the semantic meaning of the result.

### Process Exit Codes

Tools that spawn subprocesses include an `exitCode` field. A zero exit code typically means success, while non-zero indicates failure. However, the `success` field is the authoritative signal because some tools may treat certain non-zero exit codes as acceptable (for example, a linter that reports warnings but no errors).

### Error Messages

When a tool encounters an error it cannot recover from, it returns a structured error object rather than throwing an unhandled exception. For example, `hf_write_state` returns:

```json
{
  "ok": false,
  "phase": null,
  "updatedAt": null,
  "error": "HyperFlow state is not initialized. Run /hf-init first."
}
```

This allows the LLM to read the error, explain it to the user, and suggest the correct next step.

### Validation Results

Tools that validate artifacts (like `hf_validate_specs` and `hf_validate_plan`) return `errors` and `warnings` arrays. Errors block progression. Warnings do not block but should be addressed.

### Empty Results

When a tool has nothing to return, it still returns a structured object. For example, `hf_next_task` returns:

```json
{
  "success": false,
  "message": "No ready tasks found. All tasks may be complete or blocked."
}
```

This is preferable to returning `null` because it gives the LLM a clear message to present to the user.

### Schema Validation Failures

If the arguments passed to a tool fail schema validation, the `tool()` wrapper from `@opencode-ai/plugin` catches the error before `execute` runs. The LLM receives a validation error and can retry with corrected arguments.

---

## How Tool Delegation to the NPM Package Works

A common source of confusion is the relationship between the tool files in `.opencode/tools/` and the `opencode-hyperflow` npm package. Understanding this delegation model is key to understanding how HyperFlow is structured.

### The Two-Layer Architecture

HyperFlow uses a two-layer architecture for tools:

**Layer 1: The Tool Wrapper** (in `.opencode/tools/`)

This is the file that OpenCode sees and executes. It:

1. Imports `tool` from `@opencode-ai/plugin`
2. Declares the tool's description and argument schema
3. Implements the `execute` function
4. Imports the actual business logic from the npm package

**Layer 2: The Implementation** (in `opencode-hyperflow/dist/...`)

This is the compiled TypeScript from the `opencode-hyperflow` npm package. It contains:

- File I/O logic
- Process spawning
- Stack detection algorithms
- Test result parsing
- State validation
- Artifact repository operations

### Why Two Layers?

The separation exists for several important reasons:

**1. Plugin Model Compatibility**

OpenCode's plugin system expects tool files to export an object created by the `tool()` wrapper. The wrapper handles schema validation, context injection, and result serialization. The npm package cannot export `tool()` objects directly because it does not depend on `@opencode-ai/plugin`.

**2. Independent Versioning**

The tool wrappers in `.opencode/tools/` are installed into your project and can be customized. The implementation in `node_modules/opencode-hyperflow/` is versioned and updated via npm. You can update the package without losing local tool customizations.

**3. Deterministic Side Effects**

All deterministic side effects (file writes, process execution, exact computations) happen in the npm package. The tool wrapper is a thin adapter that translates between the OpenCode plugin interface and the package's function signatures.

**4. Standalone Usage**

Because the actual logic lives in the npm package, you can use HyperFlow functions outside of OpenCode:

```typescript
import { hf_ingest_prd, hf_atomize_prd } from 'opencode-hyperflow';

const result = await hf_ingest_prd({
  targetDir: '.',
  prdPath: 'docs/prd.md'
});
```

### Example Delegation Chain

Here is the complete delegation chain for `hf_run_tests`:

1. User types `/hf-verify`
2. LLM decides to call `hf_run_tests` with `{ targetDir: "." }`
3. OpenCode executes `.opencode/tools/hf_run_tests.ts`
4. The `execute` function calls `hf_run_tests` from `opencode-hyperflow/dist/tools/testing.js`
5. The npm package function spawns the test process, captures output, and parses results
6. Results flow back up the chain to the LLM

### Direct Repository Access

Some tools bypass the npm package functions and use `ArtifactRepository` directly. For example, `hf_read_state` and `hf_write_state` instantiate `ArtifactRepository` from `opencode-hyperflow/dist/core/artifacts/index.js` and call `readState()` or `writeState()` directly. This is appropriate when the operation is a simple repository read/write that does not need complex business logic.

### Self-Contained Tools

A few tools are entirely self-contained and do not delegate to the npm package at all. `hf_parse_failures` is the prime example. It implements all its logic (log parsing, heuristic inference, suggestion generation) directly in the tool file because it is a pure function with no side effects and no need for project-specific context beyond the log text.

---

## Tool File Patterns

After reading all 37 tool files, several patterns emerge that are worth documenting for contributors.

### Pattern 1: Simple Delegation

Most tools follow the simple delegation pattern: import a function from the npm package, call it with the tool arguments, and return the result fields.

```typescript
import { tool } from "@opencode-ai/plugin";
import { hf_some_function } from "opencode-hyperflow/dist/tools/some-module.js";

export default tool({
  description: "...",
  args: { ... },
  async execute(args, context) {
    const result = await hf_some_function({ ...args });
    return { success: true, ...result };
  },
});
```

### Pattern 2: Direct Repository Access

State and artifact tools often use `ArtifactRepository` directly.

```typescript
import { tool } from "@opencode-ai/plugin";
import { ArtifactRepository } from "opencode-hyperflow/dist/core/artifacts/index.js";

export default tool({
  description: "...",
  args: { ... },
  async execute(args) {
    const repository = new ArtifactRepository(args.targetDir);
    const state = await repository.readState();
    return { ... };
  },
});
```

### Pattern 3: Multi-Tool Files

Some files export multiple tools when the implementations are closely related.

```typescript
import { tool } from "@opencode-ai/plugin";
import { funcA, funcB } from "opencode-hyperflow/dist/tools/module.js";

export const toolA = tool({ ... });
export const toolB = tool({ ... });
export default toolA;
```

Examples: `hf_run_lint.ts` exports `hf_run_lint_tool`, `hf_run_typecheck_tool`, and `hf_run_coverage_tool`. `hf_detect_spec_drift.ts` exports both `hf_detect_spec_drift_tool` and `hf_detect_behavior_drift_tool`. `hf_write_bdd.ts` exports `hf_write_bdd_tool` and `hf_run_bdd_tool`.

### Pattern 4: Self-Contained Logic

Pure computation tools implement all logic in the tool file.

```typescript
import { tool } from "@opencode-ai/plugin";

export default tool({
  description: "...",
  args: { ... },
  async execute(args) {
    // All logic here
    return { ... };
  },
});
```

Example: `hf_parse_failures` contains helper functions for regex extraction, cause inference, and fix suggestion entirely within the tool file.

### Pattern 5: Context-Aware Defaults

Tools that accept `targetDir` often use `context.worktree` as a fallback when `targetDir` is not explicitly provided.

```typescript
async execute(args, context) {
  const result = await hf_some_function({
    targetDir: args.targetDir || context.worktree,
    ...
  });
  return { ... };
}
```

Example: `hf_ingest_prd` uses `args.targetDir || context.worktree` for the target directory.

---

## Adding Custom Tools

HyperFlow's tool system is extensible. If you need a tool that is not in the standard set, you can add one to `.opencode/tools/` in your project.

### Steps

1. Create a new file in `.opencode/tools/` named `hf_my_custom_tool.ts`.
2. Import `tool` from `@opencode-ai/plugin`.
3. Define your description, args schema, and execute function.
4. Export the tool as default.
5. Restart OpenCode to pick up the new tool.

### Example

```typescript
import { tool } from "@opencode-ai/plugin";

export default tool({
  description: "Count the number of TODO comments in the codebase.",
  args: {
    targetDir: tool.schema.string().describe("Project directory to scan"),
  },
  async execute(args) {
    // Your implementation here
    const count = 42; // placeholder
    return {
      success: true,
      todoCount: count,
    };
  },
});
```

### Best Practices

- Keep tool logic deterministic. The LLM should get the same result for the same inputs.
- Return structured data, not free-form text.
- Include a `success` boolean in every return value.
- Use the `tool.schema` API for argument validation.
- Delegate complex logic to the npm package or external libraries rather than inlining everything.
- Document what the tool reads and writes so the LLM understands its side effects.

---

## Summary

HyperFlow's 37 tools form the executable backbone of the workflow. They are the bridge between LLM reasoning and deterministic action. Every file write, every test run, every state transition happens through a tool.

The key insight is this: the LLM orchestrates, but the tools execute. The LLM decides *what* to do and *when* to do it, but it relies on tools for the *how*. This separation makes HyperFlow predictable, traceable, and safe. The LLM cannot accidentally overwrite the wrong file or misreport test results because it does not perform those actions directly. It calls a tool, and the tool performs the action with exact, validated logic.

If you are building on HyperFlow or contributing to it, understanding the tool layer is essential. Tools are where the rubber meets the road.
