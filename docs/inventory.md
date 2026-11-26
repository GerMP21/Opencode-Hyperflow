# Shipped Inventory

> **Status: 1.0.0-rc — HyperFlow v1.0 release candidate on OpenCode 2.**
> This page describes the shipped inventory: HyperFlow v1.0 on OpenCode 2, as implemented by the change `v1-parity-opencode-2`.
> The **Current shipped state** section at the end of this page states exactly what the package ships today.
> Change record: `openspec/changes/archive/2026-11-24-v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

## What this page is

The checklist of everything HyperFlow ships: the agents installed into a project, the command prompt bodies packaged with the plugin, the skills packaged with the plugin, and the tools registered with the host. It is machine-checked — the inventory test, the registry contract test and the documentation check all assert the same numbers, so the list below cannot drift from the code without a failing build.

## Agents (16)

Installed into the project as files under `.opencode/agents/`, because the host's agent API cannot register a new agent.

| Agent | Mode | Purpose |
|---|---|---|
| `ablation-analyst` | subagent | Verifies test sensitivity by temporarily removing or disabling critical behavior, confirming tests fail, then restoring original code. |
| `bdd-writer` | subagent | Focused agent for turning user-observable acceptance criteria into implementation-agnostic Gherkin scenarios. |
| `build-engineer` | subagent | Specialized agent for test-driven implementation. Follows TDD red-green-refactor cycle with minimal changes and repair cap enforcement. |
| `context-steward` | subagent | Maintains compact HyperFlow project memory, context packs, indexes, and handoff state across phases and sessions. |
| `docs-librarian` | subagent | Focused agent for locating and condensing the documentation a task actually needs with minimal token cost. |
| `fuzz-smith` | subagent | Focused agent for property and fuzz tests that prove resilience across invalid, boundary, and malformed input. |
| `hyper-conductor` | primary | Main orchestration agent for HyperFlow workflow management. Coordinates the entire development lifecycle from PRD to deployment. |
| `planning-master` | subagent | Specialized agent for creating technical plans from specifications. Designs implementation approach, estimates effort, and creates actionable plans. |
| `prd-ingestor` | subagent | Specialized agent for PRD (Product Requirements Document) ingestion and atomization. Breaks down product requirements into atomic, testable specifications. |
| `product-interviewer` | subagent | Focused agent for resolving blocking product ambiguities through targeted questions and atomic decisions. |
| `release-guardian` | subagent | Focused agent for gate-checked release preparation, CI generation, and rollback planning without deploying. |
| `review-sentinel` | subagent | Specialized agent for structured code review. Reviews implementation against specifications, tests, and quality standards. |
| `security-auditor` | subagent | Specialized agent for security audits and vulnerability detection. Scans code for secrets, dangerous patterns, and security issues. |
| `spec-architect` | primary | Converts product intent into atomic structured specifications, questions, and decisions without implementation details. |
| `task-slicer` | subagent | Specialized agent for breaking down plans into executable tasks with dependencies. Creates task dependency graphs and parallelization hints. |
| `test-strategist` | subagent | Specialized agent for designing test strategies and selecting appropriate testing frameworks for projects. |

## Command prompt bodies (21)

Packaged with the plugin rather than installed, and registered with the host by the plugin. Each body is bound to the agent that owns it.

| Command | Owning agent | Purpose |
|---|---|---|
| `/hf-ablate` | `ablation-analyst` | Run ablation testing to identify weak tests |
| `/hf-bugfix` | `hyper-conductor` | Execute bugfix workflow with regression-first safety |
| `/hf-clarify` | `product-interviewer` | Resolve open questions and ambiguities |
| `/hf-fuzz` | `fuzz-smith` | Run fuzz testing to find edge cases and bugs |
| `/hf-handoff` | `context-steward` | Generate a compact handoff summary for continuing HyperFlow work |
| `/hf-implement` | `build-engineer` | Implement one task with strict TDD and verification evidence |
| `/hf-init` | `hyper-conductor` | Initialize HyperFlow in the current project directory |
| `/hf-load-prd` | `prd-ingestor` | Ingest a PRD and atomize it into HyperFlow specs, questions, and decisions |
| `/hf-loop` | `hyper-conductor` | Implement ready tasks continuously until complete, blocked, or interrupted |
| `/hf-next` | `hyper-conductor` | Select and implement the next ready task |
| `/hf-plan` | `planning-master` | Generate a technical implementation plan from validated specs |
| `/hf-refactor` | `hyper-conductor` | Execute behavior-preserving refactor with characterization tests |
| `/hf-replan` | `planning-master` | Create a revised plan version from feedback or changed constraints |
| `/hf-reset` | `hyper-conductor` | Reset workflow state (soft or full) |
| `/hf-review` | `review-sentinel` | Structured review of implementation |
| `/hf-ship` | `release-guardian` | Prepare release artifacts and generate CI/deployment configuration |
| `/hf-spec` | `spec-architect` | Create atomic specs from freeform requirements when no PRD exists |
| `/hf-status` | `hyper-conductor` | Show current HyperFlow state, blockers, gates, and next action |
| `/hf-tasks` | `task-slicer` | Slice the active plan into an atomic task dependency graph |
| `/hf-testmap` | `test-strategist` | Build a stack-aware test strategy and command map |
| `/hf-verify` | `hyper-conductor` | Run HyperFlow quality gates and summarize verification evidence |

## Skills (37)

Packaged with the plugin and registered from packaged content. The PRD names 34 of these; the remaining three are project extensions, declared as such.

| Skill | Purpose |
|---|---|
| `aat-test-writer` | Enforces Arrange/Act/Assert test structure with one primary operation per test |
| `ablation-test-planner` | Plans behavior-targeted ablation runs that prove tests catch a removed safeguard |
| `acceptance-criteria-writer` | Produces verifiable acceptance criteria in Given/When/Then, EARS, and measurable checklist formats |
| `api-contract-designer` | Defines API contracts in the repository's native format for each system boundary |
| `architecture-planner` | Produces a minimal architecture covering modules, boundaries, interfaces, data flow, failure modes, and deployment |
| `bdd-test-writer` | Implements BDD step definitions that validate user-observable behavior |
| `characterization-test-writer` | Captures current intended behavior in tests that gate the refactor workflow |
| `ci-gate-designer` | Derives CI quality gates from the detected stack and the project's own gate configuration |
| `context-budgeter` | Selects the minimum useful context for a task or handoff |
| `data-model-designer` | Defines entities, fields, indexes, constraints, and a reversible migration plan |
| `dependency-mapper` | Maps internal and external dependencies into blocked and parallelizable task groups |
| `dependency-questionnaire` | Asks dependency questions based on approved specs and detected stack |
| `ears-spec-writer` | Writes atomic requirements in EARS obligation form with explicit triggers and responses |
| `edge-case-enumerator` | Enumerates concrete failure modes and boundary conditions for each spec |
| `failure-log-compressor` | Compresses noisy command and test logs into actionable failure summaries |
| `fixture-factory` | Builds deterministic fixtures and factories that keep tests isolated and readable |
| `fuzz-harness-writer` | Builds bounded fuzz harnesses that execute generated inputs and replay from a recorded seed |
| `gherkin-writer` | Writes independent Gherkin scenarios for user-facing behavior |
| `handoff-writer` | Writes compact continuation state for future HyperFlow sessions |
| `minimal-diff-editor` | Prevents broad AI rewrites by requiring local patches, preserved APIs, and modified-file explanations |
| `mutation-sensitivity-checker` | Judges whether tests detect behavior removal and reports weak sensitivity as a gate failure |
| `observability-planner` | Plans the minimum logs, metrics, traces, and health checks a change needs to be operable |
| `prd-atomization` | Guidelines for breaking down PRDs into atomic specifications |
| `prd-atomizer` | Breaks complete PRD documents into atomic specs, questions, and decisions |
| `prd-normalizer` | Converts raw user intent into structured product requirements |
| `property-test-generator` | Generates invariant-based property tests whose inputs are executed by a real harness |
| `regression-test-writer` | Writes failing-first regression tests that reproduce a reported bug and link to its bug spec |
| `release-checklist-writer` | Produces the release artifact set, rollback plan, and checklists without performing a release |
| `replanning-strategist` | Regenerates a plan from feedback and records a plan comparison with migration steps |
| `requirements-interviewer` | Generates blocking clarification questions and records answers as decisions |
| `secure-code-review` | Performs a read-only security review and records findings for the security gate |
| `stack-questionnaire` | Asks required stack questions when no project stack is detectable |
| `task-dag-builder` | Generates atomic dependency-aware task DAGs mapped to specs, acceptance criteria, and expected tests |
| `tdd-red-green-refactor` | Enforces the full TDD loop from failing test through passing refactor |
| `tdd-workflow` | Test-Driven Development red-green-refactor cycle guidelines |
| `test-library-selector` | Selects testing tools dynamically from repo conventions, dependencies, stack, framework defaults, and ecosystem standards |
| `workflow-gates` | Quality gate requirements and enforcement guidelines |

## Tools (42)

One registry table, registered with the host under a single namespace: the PRD's 36 tools plus seven declared additions (three task-lifecycle tools, the approval request, the aggregate verification path, the security audit and the BDD writer). The arguments and the result shape of each entry are declared once and checked against the implementation.

See [docs/tools.md](tools.md) for the per-tool contract.

## How it is enforced

| Check | What it asserts |
|---|---|
| `tests/assets/inventory.test.ts` | The counts above, valid frontmatter, no stub markers, and that every command's declared agent resolves to an installed agent |
| `tests/plugin/tool-registry.test.ts` | The registry holds exactly the 42 documented tools, that no implementation fails with a type error, and that a direct phase write is refused |
| `npm run docs:check` | That this page and the reference pages still describe the installed inventory |

## Current shipped state

The package ships the inventory described above. This table states what is installed, packaged, and registered today.

| Area | Shipped today |
|---|---|
| Agents | 16 installed as files under `.opencode/agents/` |
| Command prompt bodies | 21 packaged with the plugin and registered by it; never copied into the project |
| Skills | 37 packaged with the plugin and registered from packaged content; never copied |
| Tools | 43 registry entries with declared arguments and stable results; never copied |
| Registry | One table; a file added to the source tree does not become a tool |
| Installed structure | The installer writes the 16 agent files, the full `.hyperflow/` artifact tree, and the plugin directory `.opencode/plugins/hyperflow/` holding the manifest `package.json` and the entry point `index.js` the host loads; it creates no `.opencode/commands/`, `.opencode/skills/`, or `.opencode/tools/` |

## See also

- [docs/tools.md](tools.md) — the per-tool contract
- [docs/agents.md](agents.md) — what each agent is for
- [docs/commands.md](commands.md) — what each command does
- [docs/skills.md](skills.md) — how skills are loaded and used
- [README.md](../README.md) — the product in one page
