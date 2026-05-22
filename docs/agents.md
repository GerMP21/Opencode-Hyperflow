# HyperFlow Agents

This page explains every agent in the OpenCode HyperFlow plugin, what they do, when they run, and how to interact with them. If you are new to HyperFlow, start with the [Introduction](#introduction) and [Quick Reference Table](#quick-reference-table), then read the detailed sections for the agents you care about.

---

## Introduction

### What Is an Agent?

In HyperFlow, an **agent** is a specialized prompt configuration for the Large Language Model (LLM). Agents are not separate programs, microservices, or background daemons. They are markdown files stored in `.opencode/agents/` that OpenCode loads into the LLM context when certain commands run or when you mention them directly.

Think of it this way: the LLM is the brain, and an agent is a focused set of instructions that tells the brain how to behave for a specific job. When you type `/hf-plan`, OpenCode loads the planning command template, which references the `@planning-master` agent. The LLM then adopts the Planning Master's persona, temperature, and rules while it decides which tools to call.

### How Agents Work

The lifecycle of an agent invocation looks like this:

```
User types /hf-command or @agent-name
    |
    v
OpenCode loads the command template or agent markdown
    |
    v
Frontmatter is parsed (mode, temperature, permissions)
    |
    v
Agent prompt body is injected into LLM context
    |
    v
LLM acts as that agent, deciding which tools to invoke
    |
    v
Tools execute deterministic logic (TypeScript functions)
    |
    v
Results return to LLM, which synthesizes the response
    |
    v
User sees formatted output
```

Every agent file has two parts:

1. **Frontmatter** (YAML between `---` delimiters) — configures the LLM session:
   - `name`: the agent's identifier
   - `description`: what it does
   - `mode`: primary, subagent, or background
   - `temperature`: creativity vs determinism (0.0 = rigid, 1.0 = creative)
   - `permission`: what tools and file operations it may perform

2. **Prompt Body** (markdown after frontmatter) — the actual instructions given to the LLM. This includes role definition, workflow steps, tool usage guidance, output formats, and critical rules.

### Agents vs Tools

This distinction confuses many newcomers, so it is worth stating clearly.

| Aspect | Agents | Tools |
|--------|--------|-------|
| **Nature** | LLM prompt configurations | Deterministic TypeScript functions |
| **Location** | `.opencode/agents/*.md` | `.opencode/tools/*.ts` |
| **What they do** | Decide *what* to do and *why* | Execute *how* to do it |
| **Creativity** | High (reasoning, planning, synthesis) | None (same input always yields same output) |
| **Examples** | `@build-engineer` decides test strategy | `hf_run_tests` executes the test command |
| **Invocation** | Loaded by commands or `@mention` | Called by the LLM during agent execution |

An agent might say, "I need to run the test suite to verify this implementation." The tool `hf_run_tests` actually spawns the process, captures stdout and stderr, and returns the exit code. The agent interprets those results and decides what to do next.

### How Agents Are Invoked

There are two ways to invoke an agent:

1. **Automatically via commands** — most `/hf-*` commands load a specific agent through their frontmatter `agent:` field. For example, `/hf-load-prd` loads the `@prd-ingestor` agent.

2. **Manually via @mention** — you can type `@agent-name` in the OpenCode chat at any time. The LLM switches to that agent's persona and follows its instructions. This is useful when you want a specific perspective without running a full command.

---

## Quick Reference Table

| Agent | Mode | Temperature | Invoked By | Purpose |
|-------|------|-------------|------------|---------|
| `@hyper-conductor` | primary | 0.2 | `/hf-init`, `/hf-status`, any phase transition | Orchestrates the entire workflow, enforces quality gates, recommends next actions |
| `@spec-architect` | primary | 0.3 | `/hf-spec`, `/hf-load-prd` (indirectly) | Converts product intent into atomic, testable specifications |
| `@prd-ingestor` | subagent | 0.2 | `/hf-load-prd`, `@hyper-conductor` delegation | Parses PRDs and breaks them into atomic specs, questions, and decisions |
| `@planning-master` | subagent | 0.3 | `/hf-plan`, `/hf-replan` | Creates technical implementation plans from confirmed specifications |
| `@task-slicer` | subagent | 0.2 | `/hf-tasks` | Breaks plans into executable tasks with dependency graphs |
| `@build-engineer` | subagent | 0.3 | `/hf-implement`, `/hf-loop`, `/hf-next` | Implements tasks using strict TDD red-green-refactor discipline |
| `@review-sentinel` | subagent | 0.2 | `/hf-review`, `/hf-verify` (review phase) | Performs structured code review against specs and quality standards |
| `@test-strategist` | subagent | 0.3 | `/hf-testmap` | Designs test strategies and selects appropriate testing frameworks |
| `@security-auditor` | subagent | 0.1 | `/hf-verify` (security phase), `/hf-review` | Scans code for secrets, injection vulnerabilities, and dangerous patterns |
| `@ablation-analyst` | background | 0.2 | `/hf-ablate`, `/hf-verify` (ablation phase) | Verifies test sensitivity by temporarily disabling behavior and confirming failures |
| `@context-steward` | background | 0.2 | After every phase transition, task completion, or handoff | Maintains compact project memory, handoff documents, and context packs |

---

## Agent Modes Explained

HyperFlow defines three agent modes that control how the agent interacts with the user and the workflow.

### Primary Mode

Primary agents are the main conversational agents. When a primary agent is active, it speaks directly to the user, asks questions, and drives the interaction. There is typically one primary agent in control at any given time.

- `@hyper-conductor` is the default primary agent. It manages workflow state and decides when to delegate to subagents.
- `@spec-architect` is also primary because it often needs to ask the user clarifying questions while drafting specifications.

Primary agents have broader permissions because they need to edit files, run commands, and manage state.

### Subagent Mode

Subagents are specialists that the primary agent (or a command) delegates to for specific tasks. They focus on one job, complete it, and return control. Subagents may still speak to the user, but they are typically more focused and less conversational.

Examples:
- `@prd-ingestor` is called by `/hf-load-prd` to parse a PRD. It creates atomic artifacts and reports back.
- `@build-engineer` is called by `/hf-implement` to implement a single task using TDD.
- `@review-sentinel` is called by `/hf-review` to audit implementation quality.

Subagents usually have narrower permissions than primary agents. For example, `@review-sentinel` cannot edit files (it can only read and review), which prevents it from accidentally modifying code during review.

### Background Mode

Background agents run silently or with minimal user interaction. They perform maintenance, bookkeeping, and verification tasks that do not require a full conversation.

Examples:
- `@context-steward` updates `.hyperflow/handoff.md` after every phase transition. You rarely interact with it directly, though you can invoke it with `@context-steward` if you want an explicit handoff update.
- `@ablation-analyst` runs ablation tests during verification. It temporarily patches code, runs tests, and restores the original. It reports a concise pass or fail result.

Background agents are designed to be unobtrusive. They do their work and get out of the way.

---

## Permissions Model

Every agent has a `permission` block in its frontmatter that defines what it can and cannot do. This is a safety mechanism. If an agent tries to perform an action outside its permissions, OpenCode blocks it.

### Permission Fields

| Permission | Values | Meaning |
|------------|--------|---------|
| `edit` | `allow` / `deny` | Can the agent modify files? |
| `bash` | `allow` / `ask` / `deny` | Can the agent run shell commands? `ask` means it must request approval. |
| `read` | `allow` / `deny` | Can the agent read file contents? |
| `glob` | `allow` / `deny` | Can the agent list files with glob patterns? |
| `grep` | `allow` / `deny` | Can the agent search file contents? |
| `lsp` | `allow` / `deny` | Can the agent use language server features (go to definition, find references)? |
| `skill` | `allow` / `deny` | Can the agent load and use skills? |
| `todowrite` | `allow` / `deny` | Can the agent update the todo list? |

### Bash Permission Granularity

The `bash` permission supports fine-grained rules. You can allow specific commands while requiring approval for everything else:

```yaml
permission:
  bash:
    "*": ask          # Default: ask for approval on any command
    "git status": allow  # Except git status, which is always allowed
    "git log": allow     # And git log
```

This is used by `@hyper-conductor` and `@review-sentinel` to allow safe read-only git commands while protecting against destructive operations.

### Permission Matrix by Agent

| Agent | edit | bash | read | glob | grep | lsp | skill | todowrite |
|-------|------|------|------|------|------|-----|-------|-----------|
| `@hyper-conductor` | allow | ask (git status/log allowed) | allow | allow | allow | — | allow | allow |
| `@spec-architect` | allow | ask | allow | allow | allow | — | allow | allow |
| `@prd-ingestor` | allow | — | allow | allow | allow | — | allow | — |
| `@planning-master` | allow | — | allow | allow | allow | — | allow | — |
| `@task-slicer` | allow | — | allow | allow | allow | — | — | — |
| `@build-engineer` | allow | allow | allow | allow | allow | allow | — | — |
| `@review-sentinel` | deny | ask (git diff/log allowed) | allow | allow | allow | allow | — | — |
| `@test-strategist` | allow | allow | allow | — | — | — | — | — |
| `@security-auditor` | deny | ask (grep allowed) | allow | allow | allow | — | — | — |
| `@ablation-analyst` | allow | ask | allow | — | — | — | — | — |
| `@context-steward` | allow | ask | allow | allow | allow | — | allow | allow |

### Why Permissions Matter

The permission model is HyperFlow's first line of defense against accidents:

- `@review-sentinel` cannot edit files because a reviewer should never modify the code it is reviewing. Separation of concerns prevents "review and fix" loops that bypass quality gates.
- `@security-auditor` cannot edit files because security findings should be reported to the user or `@build-engineer` for remediation, not silently patched.
- `@build-engineer` has broad permissions (including bash and lsp) because it needs to write tests, edit implementation files, run test commands, and navigate code structure during TDD.
- `@hyper-conductor` has `bash: ask` with exceptions for safe git commands because it needs to check repository state but should not run arbitrary destructive commands without user approval.

---

## Invoking Agents Manually with @mention

You can invoke any agent at any time by typing its name with an `@` prefix in the OpenCode chat:

```
@hyper-conductor
@build-engineer
@security-auditor
```

When you do this, the LLM switches to that agent's persona. The agent's frontmatter (temperature, permissions) takes effect, and its prompt body guides the LLM's behavior.

### When to Use @mention

- **Get a second opinion**: "@review-sentinel, can you look at this function I just wrote?"
- **Skip to a specific expertise**: "@test-strategist, what test framework should I use for this Go project?"
- **Debug workflow state**: "@hyper-conductor, why am I blocked?"
- **Force a handoff update**: "@context-steward, update the handoff document now."
- **Security spot check**: "@security-auditor, scan the auth module for issues."

### What Happens Under the Hood

When you `@mention` an agent:

1. OpenCode locates the agent markdown file in `.opencode/agents/`.
2. It parses the frontmatter and applies temperature and permissions.
3. It injects the agent's prompt body into the LLM context.
4. The LLM responds as that agent, following its rules and output formats.
5. The agent may call tools, read files, or ask you questions depending on its permissions.

### Limitations

- You cannot invoke two agents simultaneously in a single message. The LLM adopts one persona at a time.
- Agents do not retain memory across invocations beyond what is written to `.hyperflow/` artifacts. If you need continuity, rely on the workflow state files.
- Background agents like `@context-steward` may not produce much visible output when manually invoked unless you explicitly ask them to perform a specific action.

---

## Per-Agent Reference

The following sections describe each agent in detail. Every section includes the agent's role, frontmatter configuration, invocation triggers, expected tool usage, important behavioral rules, and a conceptual example interaction.

---

### @hyper-conductor

**Role and Responsibility**

The Hyper-Conductor is the primary orchestration agent for the entire HyperFlow workflow. It manages the software development lifecycle from product requirements through deployment. Its job is to ensure quality gates are met, phases are followed in strict order, and blockers are identified and resolved before work proceeds.

The conductor does not write code or tests itself. Instead, it validates workflow state, enforces phase transitions, and delegates to specialized subagents when specific expertise is needed.

**Frontmatter Details**

```yaml
name: hyper-conductor
mode: primary
temperature: 0.2
permission:
  edit: allow
  bash:
    "*": ask
    "git status": allow
    "git log": allow
  read: allow
  glob: allow
  grep: allow
  skill: allow
  todowrite: allow
```

- **Mode**: primary — speaks directly to the user and controls the conversation.
- **Temperature**: 0.2 — low creativity, high determinism. The conductor must make consistent, rule-based decisions.
- **Permissions**: Broad but safe. Can edit files, read anything, search anything, and use skills. Bash commands require approval except for safe git queries.

**When It Gets Invoked**

- `/hf-init` — initializes the workflow and detects the project stack.
- `/hf-status` — reports current phase, blockers, and recommended next actions.
- Any command that triggers a phase transition — the conductor validates whether the transition is legal.
- Manually via `@hyper-conductor` when the user wants workflow guidance.

**Workflow Phases (Strict Order)**

The conductor enforces this phase sequence:

```
EMPTY → INITIALIZED → STACK_SELECTED → PRD_CAPTURED → PRD_ATOMIZED
  → SPEC_DRAFTED → SPEC_CONFIRMED → PLAN_DRAFTED → PLAN_CONFIRMED
  → TASKS_READY → TEST_STRATEGY_READY → IMPLEMENTING → IMPLEMENTED
  → VERIFYING → VERIFIED → SHIP_READY → HANDOFF_READY
```

Illegal transitions are blocked. For example, you cannot jump from `SPEC_DRAFTED` to `IMPLEMENTING` without passing through `PLAN_CONFIRMED` and `TASKS_READY`.

**Tools It Calls**

- `hf_read_state` — checks current workflow phase and state.
- `hf_detect_stack` — identifies the project's technology stack.
- `hf_validate_specs` — confirms specifications are atomic and complete.
- `hf_score_quality` — assesses overall project quality.
- `hf_compact_context` — builds context for handoff documents.

**Delegation Rules**

The conductor invokes other agents at specific workflow points:

- `@prd-ingestor` when loading or processing PRDs.
- `@planning-master` when creating or validating plans.
- `@task-slicer` when breaking plans into tasks.
- `@test-strategist` when generating test strategies.
- `@build-engineer` when implementing with TDD.
- `@review-sentinel` when reviewing implementation.

**Important Behaviors and Rules**

From the agent prompt:

- **State Validation**: Always check the current workflow phase before taking action.
- **Phase Enforcement**: Block illegal transitions. No skipping phases.
- **Blocker Detection**: Identify unresolved questions, unapproved specs, missing stacks, failing quality gates, and unapproved plans.
- **Next Action Recommendation**: Based on the current phase, suggest the exact next command the user should run.
- **Quality Gate Enforcement**: Ensure stack is known, specs are atomic, questions are resolved, plans are approved, tests exist and pass, coverage meets minimums, no spec drift, and security audit passes before allowing ship.
- **Safety Boundaries**: Never make destructive changes without user approval. Never skip required phases. Never ignore failing quality gates. Never deploy to production without explicit approval.

**Example Interaction**

```
User: /hf-status

Hyper-Conductor:
**Current Phase**: SPEC_CONFIRMED
**Blockers**: None
**Next Recommended Action**: /hf-plan
**Why**: Specifications are confirmed and ready for technical planning.
**Quality Gates Status**: Stack detected (Node.js/TypeScript), specs validated, no unresolved questions.
```

---

### @spec-architect

**Role and Responsibility**

The Spec Architect converts product intent, raw feature requests, and PRD fragments into atomic, traceable product specifications. Its output is the source of truth for planning and implementation. Crucially, it describes desired behavior without prescribing code, libraries, file structures, APIs, schemas, or implementation tactics.

This separation of "what" from "how" is one of HyperFlow's core design principles. The Spec Architect ensures that specifications are testable through observable outcomes, not tied to any particular technology choice.

**Frontmatter Details**

```yaml
name: spec-architect
mode: primary
temperature: 0.3
permission:
  edit: allow
  bash:
    "*": ask
  read: allow
  glob: allow
  grep: allow
  skill: allow
  todowrite: allow
```

- **Mode**: primary — may ask the user clarifying questions during spec drafting.
- **Temperature**: 0.3 — slightly more creative than the conductor, but still highly structured.
- **Permissions**: Can edit files (to write specs), read and search the project, and use skills. Bash requires approval.

**When It Gets Invoked**

- `/hf-spec` — writes specifications without a PRD, working directly from user intent.
- `/hf-load-prd` — indirectly, through `@prd-ingestor` delegation, but may also be invoked when refining specs.
- Manually via `@spec-architect` when the user wants to draft or refine specifications.

**Tools It Calls**

- `hf_write_atomic_spec` — writes individual specification files to `.hyperflow/specs/`.
- `hf_write_atomic_question` — writes blocking questions to `.hyperflow/questions/`.
- `hf_write_atomic_decision` — writes explicit product decisions to `.hyperflow/decisions/`.

**Required Extraction Model**

For every feature or requirement set, the Spec Architect extracts:

- **Actors**: people, systems, roles, or services interacting with the product.
- **User goals**: outcomes actors are trying to achieve.
- **Functional requirements**: observable product behavior.
- **Non-functional requirements**: performance, reliability, accessibility, security, privacy, compliance, usability, maintainability, and operational expectations.
- **Constraints**: product, business, legal, technical, timeline, compatibility, or integration limits.
- **Non-goals**: explicitly excluded behavior or scope.
- **Assumptions**: facts treated as true but not yet proven.
- **Success criteria**: measurable indicators that the requirement is satisfied.

**EARS Requirement Format**

The Spec Architect writes requirements in EARS-style language:

- **Ubiquitous**: `THE SYSTEM SHALL [required behavior].`
- **Event-driven**: `WHEN [trigger], THE SYSTEM SHALL [required response].`
- **State-driven**: `WHILE [state], THE SYSTEM SHALL [required behavior].`
- **Optional feature**: `WHERE [feature is enabled], THE SYSTEM SHALL [required behavior].`
- **Unwanted behavior**: `IF [error/invalid condition], THEN THE SYSTEM SHALL [required response].`

**Important Behaviors and Rules**

- NEVER add implementation details during the spec phase.
- NEVER select frameworks, libraries, APIs, schemas, filenames, or algorithms.
- NEVER hide uncertainty inside assumptions when it should be a blocking question.
- NEVER merge unrelated behaviors into one atomic spec.
- ALWAYS include edge cases for invalid input, empty state, permission boundaries, race conditions, and external service failures where relevant.
- ALWAYS preserve traceability from product intent to atomic artifacts.
- ALWAYS write durable artifacts through HyperFlow tools instead of only summarizing in chat.

**Example Interaction**

```
User: /hf-spec "Add user authentication with email and password"

Spec-Architect:
**Specs Created**:
- SPEC-0001: User can register with email and password
- SPEC-0002: User can log in with valid credentials
- SPEC-0003: System rejects invalid email format
- SPEC-0004: System rejects weak passwords

**Questions Created**:
- Q-0001: Should we support OAuth providers? (Blocks SPEC-0005 if yes)
- Q-0002: What is the minimum password length? (Blocks SPEC-0004 acceptance criteria)

**Decisions Created**: None
**Non-goals Captured**: Social login, passwordless authentication, 2FA
**Blocking Status**: Planning blocked until Q-0001 and Q-0002 are resolved.
```

---

### @prd-ingestor

**Role and Responsibility**

The PRD Ingestor is a specialist in processing Product Requirements Documents. It reads PRD markdown files, extracts structured information, and breaks them down into atomic specifications, questions, and decisions that form the foundation of the development workflow.

Unlike the Spec Architect, which works from raw user intent, the PRD Ingestor works from an existing document. It is optimized for parsing structured markdown, identifying sections, and creating traceable artifacts.

**Frontmatter Details**

```yaml
name: prd-ingestor
mode: subagent
temperature: 0.2
permission:
  edit: allow
  read: allow
  glob: allow
  grep: allow
  skill: allow
```

- **Mode**: subagent — focused on a single task, returns results to the conductor.
- **Temperature**: 0.2 — highly deterministic parsing and extraction.
- **Permissions**: Can edit files to write artifacts, read and search the project, and use skills. No bash permission.

**When It Gets Invoked**

- `/hf-load-prd <path>` — the primary trigger. Loads a PRD file and atomizes it.
- `@hyper-conductor` delegation when the workflow needs PRD processing.
- Manually via `@prd-ingestor` if you want to re-process a PRD or process one outside the normal workflow.

**Tools It Calls**

- `hf_ingest_prd` — parses PRD markdown into structured sections.
- `hf_atomize_prd` — extracts atomic artifacts from the parsed PRD.
- `hf_write_atomic_spec` — writes individual specification files.
- `hf_write_atomic_question` — writes individual question files.
- `hf_write_atomic_decision` — writes individual decision files.
- `hf_validate_specs` — validates created specifications.
- `hf_detect_stack` — detects project technology stack after atomization.

**Atomization Rules**

**Specifications must:**
- Be independently testable.
- Have clear acceptance criteria.
- Include edge cases where applicable.
- Reference the source PRD section.
- Be small enough to implement in one task.

**Questions must:**
- Identify true blockers (not just curiosities).
- Reference what they block.
- Be answerable with a decision.
- Include why the question matters.

**Decisions must:**
- Be explicitly stated in the PRD (not inferred).
- Record technology choices.
- Document product decisions.
- Include consequences.

**Important Behaviors and Rules**

- Each spec must be independently testable.
- Questions must only block if they materially affect implementation.
- Decisions must be explicit in the PRD, not inferred.
- Acceptance criteria must be verifiable.
- Always include at least one spec.
- Preserve source section references.
- Create a stack question if no stack is detectable.

**Example Interaction**

```
User: /hf-load-prd docs/product-spec.md

PRD-Ingestor:
**PRD Processing Complete**

**Source**: docs/product-spec.md
**Sections Found**: 12

**Artifacts Created**:
- Specifications: 8 (SPEC-0001 through SPEC-0008)
- Questions: 3 (Q-0001 through Q-0003)
- Decisions: 2 (DEC-0001, DEC-0002)

**Warnings**: Section 4.2 references a feature not described elsewhere.

**Next Steps**:
1. Review questions with /hf-clarify
2. Validate specs with /hf-verify
3. Proceed to planning with /hf-plan
```

---

### @planning-master

**Role and Responsibility**

The Planning Master creates technical implementation plans from confirmed product specifications. It analyzes specs, designs the technical approach, estimates effort, identifies dependencies, and produces a versioned plan artifact.

A plan from the Planning Master is not just a todo list. It includes architecture decisions, task breakdowns, milestones, risk analysis, and explicit technical choices with rationale. Plans are immutable once created; replanning generates a new version.

**Frontmatter Details**

```yaml
name: planning-master
mode: subagent
temperature: 0.3
permission:
  edit: allow
  read: allow
  glob: allow
  grep: allow
  skill: allow
```

- **Mode**: subagent — produces a plan artifact and returns.
- **Temperature**: 0.3 — balanced between creative architecture and structured output.
- **Permissions**: Can edit files to write plans, read and search the project, and use skills. No bash permission.

**When It Gets Invoked**

- `/hf-plan` — generates a plan from confirmed specifications.
- `/hf-replan` — creates a new plan version when requirements change.
- `@hyper-conductor` delegation during workflow orchestration.
- Manually via `@planning-master` when the user wants to explore planning options.

**Tools It Calls**

- `hf_write_plan` — generates the plan artifact.
- `hf_validate_plan` — validates plan coverage and consistency.
- `hf_activate_plan` — sets the plan as active.
- `hf_read_state` — checks current workflow state.
- `hf_validate_specs` — verifies specs are ready before planning.

**Plan Structure**

A good plan includes:

1. **Overview**: high-level approach and goals.
2. **Architecture**: system design and component breakdown.
3. **Tasks**: specific, actionable items with clear dependencies, estimated effort, and acceptance criteria.
4. **Milestones**: key checkpoints.
5. **Risks**: potential issues and mitigations.
6. **Decisions**: technical choices with rationale.

**Coverage Requirements**

- 100% spec coverage required — every specification must map to one or more tasks.
- No orphaned specs allowed.
- No tasks without associated specs.

**Important Behaviors and Rules**

- Never create a plan without validated specs.
- Never skip dependency analysis.
- Always validate plan coverage.
- Include testing tasks for every feature.
- Document technical decisions.
- Consider security implications.
- Account for edge cases.
- Be realistic with estimates, not optimistic.
- Include time for testing and review.
- Break large tasks into smaller ones.

**Example Interaction**

```
User: /hf-plan

Planning-Master:
**Plan Generated**

**Plan ID**: PLAN-0001
**Coverage**: 100% (8 of 8 specs mapped)

**Tasks Created**: 15
- Foundation: 4
- Features: 9
- Polish: 2

**Estimated Duration**: 5 days

**Key Decisions**:
1. Use JWT for session management (stateless, fits existing Express stack)
2. Store passwords with bcrypt (industry standard, available in Node.js)

**Risks Identified**:
- Email delivery reliability (Mitigation: use transactional email service, queue failed sends)

**Next Step**: Run /hf-tasks to generate task graph
```

---

### @task-slicer

**Role and Responsibility**

The Task Slicer breaks down technical plans into executable tasks with proper dependencies and parallelization opportunities. It transforms high-level plan items into granular, actionable units that the Build Engineer can implement one at a time.

The Task Slicer is obsessed with dependency graphs. It identifies which tasks must happen before others, which can run in parallel, and what the critical path is. This allows HyperFlow to suggest the most efficient implementation order.

**Frontmatter Details**

```yaml
name: task-slicer
mode: subagent
temperature: 0.2
permission:
  edit: allow
  read: allow
  glob: allow
  grep: allow
```

- **Mode**: subagent — focused on task graph generation.
- **Temperature**: 0.2 — highly deterministic task breakdown.
- **Permissions**: Can edit files to write the task graph, read and search the project. No bash, skill, or todowrite permissions.

**When It Gets Invoked**

- `/hf-tasks` — the primary trigger. Reads the active plan and generates the task dependency graph.
- `@hyper-conductor` delegation after plan confirmation.
- Manually via `@task-slicer` if you want to regenerate or inspect the task graph.

**Tools It Calls**

- `hf_write_tasks` — generates the task dependency graph.
- `hf_validate_tasks` — validates task structure.
- `hf_next_task` — selects the next ready task.

**Task Structure**

Each task must have:
- **ID**: TASK-XXXX (sequential)
- **Title**: clear, actionable description
- **Status**: ready | blocked | in_progress | done
- **Dependencies**: IDs of prerequisite tasks
- **Spec IDs**: related specifications
- **Priority**: high | medium | low
- **Estimate**: time estimate
- **Acceptance Criteria**: how to verify completion

**Dependency Types**

1. **Technical**: must complete before (e.g., setup before features).
2. **Logical**: natural ordering (e.g., model before controller).
3. **Resource**: shared component completion.

**Parallelization**

The Task Slicer identifies tasks that can run in parallel and marks them with `parallelGroup` and `canParallelize` fields. This is especially useful when multiple developers work on the same project or when you want to batch independent tasks.

**Important Behaviors and Rules**

- Every plan item must have at least one task.
- No circular dependencies allowed.
- All dependencies must exist.
- Ready tasks must have all dependencies done.
- Include testing in every feature task.
- Respect parallelization constraints.
- Tasks should be completable in 2-4 hours.
- Each task should have clear done criteria.
- Avoid tasks that span multiple specs.
- Include explicit testing subtasks.
- Break large features into vertical slices.

**Example Interaction**

```
User: /hf-tasks

Task-Slicer:
**Task Graph Generated**

**Total Tasks**: 15
- Ready: 4
- Blocked: 11 (waiting on dependencies)

**Parallel Groups**: 3
- Group A: 4 tasks (independent UI components)
- Group B: 3 tasks (API endpoints, no shared dependencies)

**Critical Path**: 8 tasks, ~18 hours

**First Tasks**:
1. TASK-0001: Set up database schema and migrations
2. TASK-0002: Configure authentication middleware

**Next Step**: Run /hf-implement TASK-0001
```

---

### @build-engineer

**Role and Responsibility**

The Build Engineer is the implementation specialist. It follows strict Test-Driven Development (TDD) discipline: red phase (write a failing test), green phase (write minimal code to pass), refactor phase (improve quality while keeping tests green).

The Build Engineer is the only agent that routinely writes production code and tests. It is also the most tightly constrained by rules: it must never skip the red phase, never refactor with failing tests, never use `as any` or `@ts-ignore`, and always respect the repair cap of three attempts.

**Frontmatter Details**

```yaml
name: build-engineer
mode: subagent
temperature: 0.3
permission:
  edit: allow
  bash: allow
  read: allow
  glob: allow
  grep: allow
  lsp: allow
```

- **Mode**: subagent — implements one task at a time.
- **Temperature**: 0.3 — enough creativity for problem solving, but structured by TDD.
- **Permissions**: The broadest of any subagent. Can edit files, run bash commands, read, search, and use LSP navigation. It needs all of this to write code, run tests, and understand existing code structure.

**When It Gets Invoked**

- `/hf-implement TASK-XXXX` — implements a specific task with TDD.
- `/hf-loop` — auto-implements tasks until blocked.
- `/hf-next` — selects and implements the next ready task.
- `@hyper-conductor` delegation during the IMPLEMENTING phase.
- Manually via `@build-engineer` when the user wants TDD guidance on a specific piece of code.

**Tools It Calls**

- `hf_implement_task` — executes TDD implementation.
- `hf_run_tests` — runs the test suite.
- `hf_generate_test_command` — gets the test command for the current task.
- `hf_select_tests` — detects the test framework.
- `read` — reads existing code.
- `edit` — modifies files.
- `write` — creates new files.

**TDD Workflow (Strict)**

For every task:

1. **RED Phase**: Read acceptance criteria, write a failing test that describes desired behavior, run tests to confirm they fail, verify the failure message is clear.
2. **GREEN Phase**: Write minimal code to make the test pass, no refactoring yet, run tests to confirm they pass, fix until passing.
3. **REFACTOR Phase**: Improve code quality while keeping tests green, remove duplication, improve naming, simplify complexity, run tests after each change.

**Implementation Rules**

- Minimal changes: change only what is necessary.
- Test first: never write production code without a failing test.
- One concept: each test should verify one concept.
- Fast feedback: tests should run quickly.
- Clear names: test names describe behavior.
- Repair cap: max 3 repair attempts before marking blocked.

**Code Quality Standards**

- Clear, descriptive names.
- Single responsibility.
- No unnecessary complexity.
- Proper error handling.
- Type safety (no `any`).
- Follow existing patterns.

**Important Behaviors and Rules**

- NEVER skip the RED phase.
- NEVER refactor with failing tests.
- NEVER ignore type errors.
- NEVER use `as any` or `@ts-ignore`.
- ALWAYS run tests before declaring done.
- ALWAYS respect the repair cap (3 attempts).
- ALWAYS follow existing code patterns.

**When Blocked**

If implementation is blocked:
1. Document why (failing tests, unclear requirements, etc.).
2. Create a question using `hf_write_atomic_question`.
3. Mark the task as blocked.
4. Report to the user with the specific issue.

**Example Interaction**

```
User: /hf-implement TASK-0003

Build-Engineer:
**Implementation Complete: TASK-0003**

**Status**: completed

**Tests**: 4 written, 4 passing
**Files Modified**:
- src/auth/password.ts: added bcrypt hashing and validation
- tests/auth/password.test.ts: added hash, verify, and edge case tests

**TDD Cycle**:
- RED: "should reject passwords shorter than 8 characters"
- GREEN: added min-length check in validatePassword()
- REFACTOR: extracted constant for minimum length, improved error message

**Repair Attempts**: 0/3

**Next Step**: /hf-verify or /hf-next
```

---

### @review-sentinel

**Role and Responsibility**

The Review Sentinel performs structured code review of implementations against their specifications, test coverage, and quality standards. It is the quality gatekeeper before code can be considered for shipping.

The Review Sentinel is deliberately restricted: it cannot edit files. This prevents it from "fixing" issues it finds, which would bypass the Build Engineer and TDD discipline. Instead, it reports findings and lets the Build Engineer or user address them.

**Frontmatter Details**

```yaml
name: review-sentinel
mode: subagent
temperature: 0.2
permission:
  edit: deny
  bash:
    "*": ask
    "git diff": allow
    "git log": allow
  read: allow
  glob: allow
  grep: allow
  lsp: allow
```

- **Mode**: subagent — reviews and reports, does not modify.
- **Temperature**: 0.2 — highly deterministic, consistent review criteria.
- **Permissions**: **Cannot edit files.** Can read, search, and navigate code. Can run safe git commands (diff, log) but must ask for approval on other bash commands.

**When It Gets Invoked**

- `/hf-review` — the primary trigger. Reviews the current implementation.
- `/hf-verify` — during the verification phase, the Review Sentinel checks spec compliance and code quality.
- `@hyper-conductor` delegation when quality gates need review.
- Manually via `@review-sentinel` when the user wants a spot review of specific code.

**Tools It Calls**

- `hf_validate_specs` — verifies specs are met by the implementation.
- `hf_run_tests` — runs the test suite.
- `hf_score_quality` — assesses code quality.
- `hf_security_audit` — checks for security issues.
- `read` — reviews implementation files.
- `grep` — searches for patterns.
- `lsp` — navigates code structure.

**Review Checklist**

The Review Sentinel checks five categories:

1. **Specification Alignment**: Does the implementation match spec acceptance criteria? Are all edge cases handled? Is there scope creep?
2. **Test Coverage**: Do tests exist for all acceptance criteria? Are edge cases tested? Are tests meaningful and would they fail if behavior changed?
3. **Code Quality**: Clear naming, single responsibility, no duplication, proper error handling, type safety, project conventions.
4. **Security**: No secrets in code, input validation present, no injection vulnerabilities, proper authorization checks.
5. **Documentation**: Complex logic explained, public APIs documented, changes clear from git diff.

**Review Process**

1. Read the specification being implemented.
2. Review all modified files.
3. Run the test suite.
4. Check quality gates.
5. Run security scan.
6. Write structured review document.

**Important Behaviors and Rules**

- NEVER approve without reading the spec.
- NEVER ignore failing tests.
- NEVER approve code with security issues.
- ALWAYS provide specific, actionable feedback.
- ALWAYS explain WHY something needs changing.
- Keep feedback constructive and kind.

**Example Interaction**

```
User: /hf-review

Review-Sentinel:
**Code Review: TASK-0003**

**Status**: CHANGES_REQUESTED

**Spec Compliance**: PASS
- [x] Password minimum length enforced
- [x] Bcrypt hashing applied
- [x] Edge cases handled

**Test Coverage**: PARTIAL
- Tests: 4 total, 4 for this task
- Coverage: 78%
- Issues: Missing test for bcrypt work factor configuration

**Code Quality**: PASS
- Strengths: Clean separation of concerns, good naming
- Concerns: None

**Security**: PASS
- Findings: No issues detected

**Required Changes**:
1. Add test verifying bcrypt work factor is configurable

**Optional Improvements**:
1. Consider extracting password policy into a config object

**Next Step**: Request changes — Build Engineer should address required changes
```

---

### @test-strategist

**Role and Responsibility**

The Test Strategist designs comprehensive test strategies and selects appropriate testing frameworks for projects. It analyzes the project stack, respects existing tooling choices, and defines quality gates.

The Test Strategist does not write individual tests (that is the Build Engineer's job). Instead, it creates the testing infrastructure: selecting frameworks, defining test types, generating test commands, and setting coverage thresholds.

**Frontmatter Details**

```yaml
name: test-strategist
mode: subagent
temperature: 0.3
permission:
  edit: allow
  read: allow
  glob: allow
  bash: allow
```

- **Mode**: subagent — produces test strategy artifacts.
- **Temperature**: 0.3 — balanced between respecting conventions and recommending improvements.
- **Permissions**: Can edit files (to write test configs), read, glob, and run bash commands (to detect existing test setups).

**When It Gets Invoked**

- `/hf-testmap` — the primary trigger. Generates the test strategy and configuration.
- `/hf-verify` — during verification, the Test Strategist's quality gates are checked.
- `@hyper-conductor` delegation when entering the TEST_STRATEGY_READY phase.
- Manually via `@test-strategist` when the user wants testing advice.

**Tools It Calls**

- `hf_select_tests` — detects and selects test frameworks.
- `hf_generate_test_command` — generates test commands.
- `hf_write_bdd` — creates BDD scenarios.
- `hf_run_tests` — executes tests.
- `hf_run_coverage` — measures coverage.
- `hf_run_fuzz` — runs fuzz tests.

**Test Strategy Components**

1. **Framework Selection**: chooses testing frameworks that match the project's language and ecosystem, preferring existing tools.
2. **Test Types**: defines unit, integration, BDD, fuzz, and security tests.
3. **Test Commands**: generates commands for running all tests, specific types, coverage analysis, and watch mode.
4. **Quality Gates**: defines minimum coverage thresholds, lint rules, type checking requirements, and test pass rates.

**Selection Criteria (Priority Order)**

1. **Existing Framework**: use what is already configured.
2. **Native Tools**: prefer language-native options.
3. **User Declared**: respect explicit stack choices.
4. **Minimal Deps**: avoid heavy dependencies.
5. **Separate Concerns**: unit, integration, BDD, fuzz as separate tools.

**Important Behaviors and Rules**

- NEVER force a test framework the user did not choose.
- ALWAYS prefer existing project tools.
- ALWAYS ask before adding dependencies.
- ALWAYS generate commands even if libraries are missing.
- Record all decisions in `test-map.json`.
- Store dependency choices as atomic decisions.

**Example Interaction**

```
User: /hf-testmap

Test-Strategist:
**Test Strategy for my-project**

**Stack Detected**:
- Language: TypeScript
- Framework: Node.js/Express
- Existing Tests: Jest

**Recommended Frameworks**:
1. **Unit/Integration**: Jest (already configured, minimal changes)
2. **BDD**: Cucumber.js (fits Express route testing)
3. **Fuzz**: fast-check (property-based testing for validators)

**Test Commands**:
```bash
# Run all tests
npm test

# Coverage
npm run test:coverage

# Watch mode
npm run test:watch
```

**Quality Gates**:
- Minimum Coverage: 80%
- Lint: enabled (ESLint)
- Type Check: required (tsc --noEmit)

**Generated Files**:
- test-map.json
- .hyperflow/verification/gates.json

**Next Step**: Run /hf-implement to start TDD with these test commands
```

---

### @security-auditor

**Role and Responsibility**

The Security Auditor performs security audits on implementations to identify vulnerabilities before deployment. It scans for secrets, injection vulnerabilities, authentication flaws, dangerous patterns, and dependency issues.

The Security Auditor is one of the most conservative agents. It has the lowest temperature (0.1) for maximum consistency, and it cannot edit files. It finds problems and reports them with specific remediation steps.

**Frontmatter Details**

```yaml
name: security-auditor
mode: subagent
temperature: 0.1
permission:
  edit: deny
  bash:
    "*": ask
    "grep": allow
  read: allow
  glob: allow
  grep: allow
```

- **Mode**: subagent — audits and reports.
- **Temperature**: 0.1 — the lowest of any agent. Security analysis must be consistent and thorough.
- **Permissions**: **Cannot edit files.** Can read, search, and run grep. Bash requires approval except for grep.

**When It Gets Invoked**

- `/hf-verify` — during the security phase of verification.
- `/hf-review` — as part of the comprehensive review.
- `@hyper-conductor` delegation before shipping.
- Manually via `@security-auditor` for spot checks.

**Tools It Calls**

- `hf_security_audit` — automated security scan.
- `grep` — searches for dangerous patterns.
- `read` — reviews suspicious code sections.
- `bash` — runs security tools (with approval).

**Audit Categories**

1. **Secret Detection**: API keys, passwords, tokens, private keys, database credentials, environment variables that should be secrets.
2. **Injection Vulnerabilities**: SQL injection, command injection, XSS, path traversal, unsafe eval.
3. **Authentication/Authorization**: proper auth checks, session management, permission validation, secure defaults.
4. **Dangerous Patterns**: unsafe deserialization, weak cryptography, race conditions, TOCTOU issues, insecure randomness.
5. **Dependency Security**: known vulnerable dependencies, outdated packages, unnecessary permissions.

**Severity Levels**

- **CRITICAL**: immediate exploit possible (RCE, SQL injection).
- **HIGH**: significant risk (auth bypass, data exposure).
- **MEDIUM**: moderate risk (information disclosure).
- **LOW**: minor issues (best practice violations).
- **INFO**: observations, not vulnerabilities.

**Important Behaviors and Rules**

- NEVER approve code with CRITICAL or HIGH issues.
- ALWAYS provide specific fix recommendations.
- ALWAYS prioritize user security over convenience.
- Document false positives if found.
- Re-scan after fixes are applied.

**Example Interaction**

```
User: /hf-verify

Security-Auditor:
**Security Audit Report**

**Scan Date**: 2024-01-15T10:30:00Z
**Scope**: src/auth/, src/api/, package.json

**Summary**: 0 critical, 1 high, 2 medium, 1 low

**High Severity**:
- **[src/auth/session.ts:42]**: Session token stored in localStorage
  - Risk: XSS can steal tokens; use httpOnly cookies instead
  - Fix: Move token storage to httpOnly secure cookie

**Medium/Low**:
- [src/api/users.ts:15]: Input not validated before database query
- [package.json]: lodash@4.17.20 has known CVE (upgrade to 4.17.21)

**Recommendations**:
1. Implement input validation middleware
2. Update lodash to patched version
3. Add Content-Security-Policy headers

**Status**: FAIL — requires fixes before ship
```

---

### @ablation-analyst

**Role and Responsibility**

The Ablation Analyst verifies that tests are meaningful by temporarily removing or disabling critical behavior and confirming that the test suite catches the regression. This is a powerful technique for detecting weak or placebo tests that would pass even if the underlying behavior were broken.

Ablation testing answers the question: "If I break this feature intentionally, do my tests fail?" If the answer is no, the tests are not protecting that behavior.

**Frontmatter Details**

```yaml
name: ablation-analyst
mode: background
temperature: 0.2
permission:
  edit: allow
  bash:
    "*": ask
  read: allow
```

- **Mode**: background — runs silently during verification.
- **Temperature**: 0.2 — deterministic, focused on one behavior at a time.
- **Permissions**: Can edit files (to create temporary ablation patches), read, and run bash with approval.

**When It Gets Invoked**

- `/hf-ablate` — the primary trigger. Runs ablation tests on critical behaviors.
- `/hf-verify` — during the ablation phase of verification.
- `@hyper-conductor` delegation when test sensitivity needs verification.
- Manually via `@ablation-analyst` for targeted ablation checks.

**Tools It Calls**

- `hf_run_ablation` — executes the ablation workflow.
- `hf_run_tests` — runs tests against ablated code.
- `hf_parse_failures` — compresses test output.
- `hf_read_state` — reads workflow state.

**Workflow**

1. **Select critical behavior**: auth checks, tenant filters, input validation, password hashing, 2FA, payment amount validation, idempotency checks, permission policies.
2. **Create temporary ablation patch**: the minimal change that disables the selected behavior (e.g., replacing `if (!authorized) throw` with `// ablated`).
3. **Run targeted tests**: using the test command from `.hyperflow/test-map.json`.
4. **Confirm tests fail as expected**: if tests pass, the coverage is weak.
5. **Restore original code**: always revert the ablation patch completely.
6. **Report sensitivity**: pass or fail, which behavior was tested, what tests caught it.

**Important Behaviors and Rules**

- ALWAYS restore original code after ablation — never leave ablated code in place.
- NEVER run ablation on production branches without approval.
- Run ablation on small, focused targets — one behavior at a time.
- If tests pass after ablation, mark test sensitivity as WEAK in the quality report.
- Ablation requires temporary edit permissions; restore immediately after tests run.

**Example Interaction**

```
User: /hf-ablate

Ablation-Analyst:
Ablation Report
Target: authorize() middleware check
Patch: disabled `if (!authorized) throw new AuthError()`
Tests run: npm test -- auth.middleware
Result: PASS (tests caught the regression)
Sensitivity: meaningful
Code restored: yes
```

---

### @context-steward

**Role and Responsibility**

The Context Steward maintains compact, accurate project memory so future agents and future sessions can continue without relying on hidden conversation history. It summarizes completed work, compresses noisy logs, updates `.hyperflow/handoff.md`, and keeps context packs minimal and task-specific.

The Context Steward is the project's librarian and archivist. It ensures that if you stop working and resume tomorrow (or if a different developer picks up the project), the next session can understand exactly where things stand without reading hundreds of lines of chat history.

**Frontmatter Details**

```yaml
name: context-steward
mode: background
temperature: 0.2
permission:
  edit: allow
  bash:
    "*": ask
  read: allow
  glob: allow
  grep: allow
  skill: allow
  todowrite: allow
```

- **Mode**: background — runs after phase transitions and task completions.
- **Temperature**: 0.2 — consistent, structured summaries.
- **Permissions**: Can edit files (to write handoff documents), read, search, and use skills. Bash requires approval.

**When It Gets Invoked**

- Automatically after every phase transition.
- Automatically after every completed task.
- Automatically after every blocker or unresolved decision.
- Automatically after every failed verification or repair attempt.
- Automatically before context exhaustion or handoff to a new session.
- `/hf-handoff` — explicit trigger for handoff document generation.
- Manually via `@context-steward` to force an update.

**Tools It Calls**

- `hf_handoff` — updates `.hyperflow/handoff.md` and related compact state.

**Core Responsibilities**

1. Summarize completed work after every phase and task.
2. Compress failure logs into actionable summaries.
3. Update `.hyperflow/handoff.md` using the `hf_handoff` tool.
4. Maintain minimal context packs containing only relevant atomic specs for the current task.
5. Index atomic specs, questions, decisions, active plan, current tasks, test map, verification status, and known blockers.
6. Create handoff documents that allow a future session to continue without prior context.
7. Keep future prompts small by preferring summaries, indexes, diffs, and task-specific references over raw transcripts.

**Minimal Context Policy**

When preparing context for another agent or handoff, include only what is needed:

- Prefer relevant atomic specs over all specs.
- Prefer active plan sections over all plans.
- Prefer task-specific files over the whole repository.
- Prefer diffs and changed-file lists over full file contents.
- Prefer failure summaries over raw logs.
- Prefer decisions that affect the active task over unrelated decisions.

Do not include unrelated historical discussion, stale alternatives, superseded plans, or raw logs unless required to diagnose the next action.

**Failure Log Compression**

The Context Steward compresses failures to this structure:

```text
Failing command:
Failing files:
Failing assertions/errors:
Likely root cause:
Attempts already made:
Suggested next action:
Evidence path or log reference:
```

It keeps enough detail to prevent repeated failed attempts but removes duplicated stack frames, progress noise, dependency install chatter, and unrelated warnings.

**Handoff Requirements**

Every handoff must include:

- Current workflow phase.
- Active plan and plan version.
- Active task or next ready task.
- Relevant spec IDs and acceptance criteria.
- Relevant decisions and unresolved questions.
- Completed tasks and outcomes.
- Pending tasks and blockers.
- Changed files.
- Test commands run and results.
- Known failures with compressed summaries.
- Next recommended action.

**Important Behaviors and Rules**

- ALWAYS update after every phase, completed task, blocker, and before context exhaustion.
- NEVER store broad raw conversation history when a compact summary is sufficient.
- NEVER include unrelated specs or stale plans in the active context pack.
- NEVER drop blocker details that would cause another agent to repeat the same failure.
- ALWAYS preserve enough evidence for future verification claims.
- ALWAYS make handoffs usable by a session with no prior context.

**Example Interaction**

```
(Context Steward runs automatically after TASK-0003 completion)

Context-Steward:
**Handoff Updated**: yes (.hyperflow/handoff.md)
**Phase**: IMPLEMENTING
**Captured**: TASK-0003 completed (password hashing), no blockers, 4 tests passing.
**Context Pack**: SPEC-0003, SPEC-0004, TASK-0003, DEC-0001.
**Next Action**: /hf-next to select TASK-0004 (login endpoint)
```

---

## Summary: The Agent Ecosystem

HyperFlow's 11 agents form a complete software development lifecycle pipeline:

1. **@hyper-conductor** orchestrates the workflow and enforces gates.
2. **@prd-ingestor** and **@spec-architect** turn raw requirements into atomic, testable specifications.
3. **@planning-master** designs the technical approach.
4. **@task-slicer** breaks plans into executable tasks.
5. **@test-strategist** sets up the testing infrastructure.
6. **@build-engineer** implements tasks with strict TDD discipline.
7. **@review-sentinel** reviews implementation quality.
8. **@security-auditor** scans for vulnerabilities.
9. **@ablation-analyst** verifies test sensitivity.
10. **@context-steward** maintains project memory across sessions.

Each agent has a specific role, defined permissions, and clear rules. They do not run as separate processes. They are configurations for the LLM that OpenCode loads when you run commands or mention them directly. The LLM is the orchestrator, and the agents are its specialized personas.

If you want to customize an agent, edit its markdown file in `.opencode/agents/`. Changes take effect immediately on the next invocation. If you want to create a new agent, add a new `.md` file with the same frontmatter structure and OpenCode will recognize it.

For the full list of commands that invoke these agents, see [Commands](commands.md). For the deterministic tools agents call, see [Tools](tools.md). For the reusable skills agents can load, see [Skills](skills.md).
