> **Status: TARGET — HyperFlow v1.0 on OpenCode 2.**
> This page describes the behaviour HyperFlow will have once the change `v1-parity-opencode-2` is implemented.
> It is written ahead of the code. The **Current shipped state** section at the end of this page states what the released package does today and where the gap is.
> Plan of record: `openspec/changes/v1-parity-opencode-2/` — `proposal.md`, `design.md`, `specs/`, `tasks.md`.

# HyperFlow Skills

A skill is a reusable instruction module: a playbook the model loads into its working context when a task calls for it. It contains prose, rules, and checklists — never executable code. HyperFlow ships 37 skills: the 34 named by the PRD and three project extensions that the repository retains beyond that inventory.

Skills are the "how" half of the product. The workflow kernel decides *when* work may happen, tools perform the deterministic operations, and skills tell the model *how* to do the thing well once it is allowed to start.

## What a skill is

OpenCode exposes three extension points, and HyperFlow uses all three for different jobs:

- An **agent** is a persona configuration — model, temperature, permissions, system prompt. An agent answers *who* is working.
- A **tool** is a deterministic function with a declared argument schema and a stable result shape. A tool answers *what executes*.
- A **skill** is a body of guidance loaded into context on demand. A skill answers *how* the work should be done.

The distinction matters when deciding where a piece of guidance belongs. Tone, review posture, and permission scope are agent material. Reading the task graph, writing an artifact, or running a gate is tool material. Rules about sequencing, output shape, and quality bar are skill material.

### Loading a skill

Skills are registered with the host at plugin load and are not injected at startup. When the model needs guidance for a phase, it invokes the host's `skill` tool with the skill name. The host resolves the name to packaged content, appends the body to the active prompt context, and the model follows it until the task completes or another skill is loaded.

Selective loading keeps the base prompt small. The model loads `tdd-red-green-refactor` when it is about to write a failing test, `minimal-diff-editor` when it is about to edit existing code, `secure-code-review` when it is about to review a diff, and `handoff-writer` when it is about to end a session. Nothing forces the model to carry all 37 playbooks at once.

Skills compose. During a TDD implementation an agent typically loads `tdd-red-green-refactor` together with `aat-test-writer` and `fixture-factory`; during a re-plan it loads `replanning-strategist` together with `architecture-planner` and `dependency-mapper`. The model chooses the combination the task needs.

## How skills are delivered

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

Skills are packaged content. HyperFlow keeps each one at `src/assets/skills/<name>/SKILL.md`, ships it inside the published package, and registers it from `src/plugin/skill-registry.ts` during plugin setup. A project does not receive skill directories.

This follows the split the change records as decision D-D: the host's agent API can list, read, update, and remove agents but cannot add one, so agents remain installed files; commands and skills can be registered programmatically, so they are packaged instead of copied. The installer's remaining job is agents-only.

What this changes for a project:

| Situation | Behaviour |
|---|---|
| Plugin registered in `opencode.json` | All 37 skills resolve by name; no `.opencode/skills/` directory is needed |
| Plugin removed from configuration | Commands and skills are unavailable; the installed agent files remain, unmodified |
| Package upgraded | Skill content updates with the package; there is no project copy to merge or conflict with |
| Package uninstalled | No stale skill directories are left behind, because none were written |
| A skill name has no packaged definition | Registration fails with a diagnostic naming the unresolvable skill, rather than exposing a dead name |
| Doctor inspects the install | Reports the release version and the skill count of the registered surface, not a clamped constant |

A project may still keep its own skills wherever the host discovers them. Those belong to the project, are not part of the HyperFlow skill namespace, and are not counted by the HyperFlow inventory. What a project can no longer do is edit a HyperFlow skill in place and expect the edit to survive an upgrade — overrides belong in the project's own skill, not in a modified copy of a packaged one.

## Anatomy of a skill file

Every shipped skill has the same shape: YAML frontmatter, a purpose, and rules.

```markdown
---
name: prd-atomizer
description: Breaks complete PRD documents into atomic specs, questions, and decisions
status: active
---

## Purpose

Use this skill to decompose a complete PRD into traceable atomic artifacts
that can drive planning, testing, and implementation.

## Rules

- One atomic spec must cover one behavior, policy, constraint, or measurable outcome.
- Split compound requirements connected by "and", "or", multiple actors, or unrelated outcomes.
- Treat unresolved ambiguity as a question, not as an invented requirement.
- Do not add implementation plans, architecture, library choices, or code-level details.

## Output

Atomic specs, atomic questions, atomic decisions, a source map, and traceability links.

## Checklist

- [ ] Every PRD requirement maps to an artifact or is explicitly marked out of scope.
- [ ] Every artifact points back to its source section.
```

**Frontmatter.** `name` is the registration identifier and is the only name the model can load. `description` is one line stating the skill's job, written so the model can decide whether to load it from the description alone. `status` must be a non-scaffold value — a shipped skill that still announces itself as a stub fails the inventory check.

**Purpose.** One short paragraph: what the skill is for and which decision it shapes. It states the problem the model is about to face, not the skill's table of contents.

**Rules.** Imperative, ordered, one idea per bullet. The rules are the reason the skill exists: a skill whose boundaries are soft does not change model behaviour. Say what *not* to do as explicitly as what to do — "do not invent facts silently", "do not add implementation plans", "do not reformat unrelated files" are load-bearing.

**Output and checklist sections** appear when the skill produces an artifact or can be self-audited. A checklist at the end gives the model a final pass it can run without the user prompting it.

**Length and tone.** The shipped set runs roughly 40 to 95 lines per skill, and the inventory check enforces a minimum length so that a title-and-heading shell cannot pass. A skill stays near one screen; published skills use imperative present tense, name concrete artifacts and commands, and avoid hedging, persona language, and marketing. If a skill needs two pages of guidance for two different phases, it is two skills.

**No executable code.** Commands appear in a skill only as the verification the model is instructed to run, never as an implementation. A skill that needs deterministic behaviour is asking for a tool, not a longer skill.

## The 37-skill inventory

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

The inventory is the 34 skills the PRD names plus three project extensions. The extensions are shipped and registered like any other skill, but they are not PRD skills and are not counted toward the PRD's 34.

| # | Skill | Family | What it produces |
|---|---|---|---|
| 1 | `prd-normalizer` | Product & spec | A structured PRD with problem, users, goals, functional and non-functional requirements, constraints, non-goals, and assumptions |
| 2 | `prd-atomizer` | Product & spec | Atomic specs, questions, and decisions with source mapping, requirement IDs, and traceability links |
| 3 | `prd-atomization` | Product & spec | The quality bar for atomized artifacts: atomicity, completeness, traceability, and the mistakes to reject |
| 4 | `requirements-interviewer` | Product & spec | Blocking clarification questions, at most seven per round, each stating what it blocks |
| 5 | `acceptance-criteria-writer` | Product & spec | Pass/fail criteria in Given/When/Then, EARS, or measurable checklist form |
| 6 | `edge-case-enumerator` | Product & spec | Failure-mode coverage across input, empty state, permission, race, service, network, concurrency, idempotency, time, locale, and migration |
| 7 | `ears-spec-writer` | Product & spec | System obligations phrased in EARS style (`WHEN …, THE SYSTEM SHALL …`) |
| 8 | `gherkin-writer` | Product & spec | Independent BDD feature scenarios for user-facing behaviour, free of implementation detail |
| 9 | `stack-questionnaire` | Product & spec | The nine stack answers — language, frameworks, runtime, package manager, database, API style, deployment target, testing preference |
| 10 | `dependency-questionnaire` | Product & spec | Dependency choices implied by specs and stack, each question naming the spec or task it blocks |
| 11 | `architecture-planner` | Architecture & task | The minimal architecture: modules, boundaries, public interfaces, data flow, failure modes, deployment assumptions |
| 12 | `replanning-strategist` | Architecture & task | A regenerated plan with changed assumptions, a plan comparison, and the migration from the old plan |
| 13 | `dependency-mapper` | Architecture & task | A dependency graph partitioned into blocked, parallelizable, and risky work |
| 14 | `api-contract-designer` | Architecture & task | An API contract in the project's chosen form — OpenAPI, GraphQL, Protobuf, JSON Schema, TypeScript, or Python protocols |
| 15 | `data-model-designer` | Architecture & task | Entities, fields, indexes, constraints, plus migration and rollback notes |
| 16 | `task-dag-builder` | Architecture & task | A dependency-aware task graph where every task maps to spec IDs, acceptance criteria, and expected tests |
| 17 | `test-library-selector` | Testing | Test tools per level, chosen from repo conventions, dependencies, stack, framework defaults, then override |
| 18 | `aat-test-writer` | Testing | Arrange/Act/Assert tests with one primary operation and assertions on observable behaviour |
| 19 | `bdd-test-writer` | Testing | BDD tests for user-observable behaviour, with step definitions that reuse utilities and hold no business logic |
| 20 | `regression-test-writer` | Testing | A failing reproduction first, then the assertion on corrected behaviour, linked to the bug spec |
| 21 | `characterization-test-writer` | Testing | Tests that capture current intended behaviour before a refactor changes structure |
| 22 | `fixture-factory` | Testing | Deterministic fixtures and factories with no global mutable state |
| 23 | `property-test-generator` | Advanced quality | Invariant tests: round trips, idempotency, validation boundaries, authorization and ordering invariants |
| 24 | `fuzz-harness-writer` | Advanced quality | A bounded fuzz harness in smoke, targeted, or deep mode |
| 25 | `ablation-test-planner` | Advanced quality | Behaviour-removal mutants aimed at auth checks, tenant filters, validation, hashing, 2FA, payment amounts, idempotency, and permission policies |
| 26 | `mutation-sensitivity-checker` | Advanced quality | A verdict on whether the tests actually fail when behaviour is removed, as distinct from whether the code ran |
| 27 | `secure-code-review` | Advanced quality | A security review across authentication, authorization, input validation, injection, secrets, logging, file handling, SSRF, deserialization, dependencies, and crypto |
| 28 | `observability-planner` | Advanced quality | Minimal logs, metrics, traces, health checks, correlation IDs, and failure visibility |
| 29 | `ci-gate-designer` | Advanced quality | CI gates ordered install, lint, typecheck, unit, integration, BDD, coverage, fuzz smoke, security scan, build |
| 30 | `release-checklist-writer` | Advanced quality | A release checklist covering migrations, environment variables, rollback, observability, known limitations, and manual QA |
| 31 | `tdd-red-green-refactor` | Implementation, gates & token | The six-step TDD loop with RED, GREEN, and REFACTOR evidence reported at each step |
| 32 | `tdd-workflow` | Implementation, gates & token | The practical red-green-refactor playbook: how to get unstuck, what to refactor, when to split a test |
| 33 | `minimal-diff-editor` | Implementation, gates & token | Local patches that preserve public APIs, formatting, naming, and unrelated code |
| 34 | `workflow-gates` | Implementation, gates & token | The gate set with criticality, quality-score weights, and the response to a failed gate |
| 35 | `context-budgeter` | Implementation, gates & token | The smallest context pack that still allows correct action |
| 36 | `failure-log-compressor` | Implementation, gates & token | A failure summary: command, files, assertions, likely cause, next action |
| 37 | `handoff-writer` | Implementation, gates & token | A compact continuation state for the next session |

**Extensions, not PRD skills:** 3, 32, and 34 — `prd-atomization`, `tdd-workflow`, and `workflow-gates` — exist in the repository as project extensions and are retained beyond the PRD inventory. They carry the same delivery, anatomy, and registration rules as the other 34 and are documented here because a reader of the shipped bundle will meet them. The PRD's count of 34 does not include them, and no page states 37 as the PRD count.

## Skill families

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

Each family covers one stretch of the workflow. The families are a reading aid and a test-organising device; the model loads individual skills, not families.

### Product and specification (10)

These skills turn an idea into artifacts a planner and a test suite can consume. `prd-normalizer` gives raw intent a structure; `prd-atomizer` splits that structure into independently testable pieces; `prd-atomization` audits the result; `requirements-interviewer` fills the gaps that atomization exposed, and `acceptance-criteria-writer`, `ears-spec-writer`, `gherkin-writer`, and `edge-case-enumerator` turn each piece into something verifiable. `stack-questionnaire` and `dependency-questionnaire` collect the choices the repository cannot answer for itself.

The model reaches for this family at `/hf-init`, `/hf-load-prd`, `/hf-spec`, and `/hf-clarify`, and again during a re-plan when the specs turn out to be incomplete.

### Architecture and task planning (6)

This family converts approved specs into a structure that can be built. `architecture-planner` fixes the modules, boundaries, and interfaces; `api-contract-designer` and `data-model-designer` make the two surfaces that most often break later explicit; `dependency-mapper` finds what blocks what; `task-dag-builder` turns all of it into a task graph. `replanning-strategist` runs the same work again from feedback and states exactly what changed.

The model reaches for this family at `/hf-plan`, `/hf-replan`, and `/hf-tasks`. `dependency-mapper` is also what makes parallel execution safe: its blocked/parallelizable split feeds the scheduler's dependency and file-overlap grouping.

### Testing (6)

These skills decide what to test with and how to write the test that comes next. `test-library-selector` resolves the tool choice per test level — including the browser end-to-end slot — before any test is written. `aat-test-writer` sets the shape of unit and integration tests, `bdd-test-writer` covers user-facing behaviour, `regression-test-writer` and `characterization-test-writer` cover the two change workflows, and `fixture-factory` keeps the setup deterministic.

The model reaches for this family at `/hf-testmap`, `/hf-implement`, `/hf-bugfix`, `/hf-refactor`, and `/hf-verify`. It is the family loaded most often during ordinary implementation work.

### Advanced quality (6)

These skills ask whether the tests actually constrain behaviour. `property-test-generator` states invariants, `fuzz-harness-writer` builds the bounded harness that attacks them, `ablation-test-planner` chooses behaviours to remove, and `mutation-sensitivity-checker` judges whether their removal was noticed. `secure-code-review` and `observability-planner` cover the two review dimensions that are easy to skip, and `ci-gate-designer` and `release-checklist-writer` turn the whole set into gates and a ship checklist.

The model reaches for this family at `/hf-fuzz`, `/hf-ablate`, `/hf-review`, and `/hf-ship`. These skills produce evidence the gates read; they never assert a pass on the model's own authority.

### Implementation, gates, token and release (9)

This family holds the disciplines that apply across phases. `tdd-red-green-refactor` and `tdd-workflow` enforce the loop, `minimal-diff-editor` keeps the diff reviewable, and `workflow-gates` states what must be true before a phase may advance. `context-budgeter`, `failure-log-compressor`, and `handoff-writer` keep the working context and the session boundary honest. `ci-gate-designer` and `release-checklist-writer` close the loop by writing the gates the project will run without HyperFlow in the room.

The model reaches for this family at `/hf-implement`, `/hf-loop`, `/hf-next`, `/hf-verify`, `/hf-review`, `/hf-ship`, and `/hf-handoff` — effectively whenever it is about to change code or end a session.

## Skills by workflow

One skill can support more than one command; the column names the command or capability whose quality depends on it.

| Skill | Command or capability it supports |
|---|---|
| `prd-normalizer` | `/hf-spec` with no PRD; `/hf-load-prd` |
| `prd-atomizer` | `/hf-load-prd`; `/hf-spec` |
| `prd-atomization` | `/hf-load-prd` and `/hf-spec` — the audit pass before artifacts are accepted |
| `requirements-interviewer` | `/hf-clarify` |
| `acceptance-criteria-writer` | `/hf-spec`; `/hf-tasks` (each task names the criteria it satisfies) |
| `edge-case-enumerator` | `/hf-spec`; `/hf-testmap` (edge cases become test cases) |
| `ears-spec-writer` | `/hf-spec` |
| `gherkin-writer` | `/hf-spec`; `/hf-testmap` (BDD suite); `/hf-verify` (BDD gate) |
| `stack-questionnaire` | `/hf-init` |
| `dependency-questionnaire` | `/hf-init`; `/hf-plan` |
| `architecture-planner` | `/hf-plan` |
| `replanning-strategist` | `/hf-replan` — the plan-comparison artifact |
| `dependency-mapper` | `/hf-tasks`; parallel execution scheduling |
| `api-contract-designer` | `/hf-plan` — the contracts artifact |
| `data-model-designer` | `/hf-plan`; `/hf-tasks` (migration tasks) |
| `task-dag-builder` | `/hf-tasks` |
| `test-library-selector` | `/hf-testmap` — including the browser end-to-end slot and per-repository detection |
| `aat-test-writer` | `/hf-implement`; `/hf-loop` |
| `bdd-test-writer` | `/hf-testmap`; `/hf-verify` (BDD gate) |
| `regression-test-writer` | `/hf-bugfix` |
| `characterization-test-writer` | `/hf-refactor` |
| `fixture-factory` | `/hf-implement`; `/hf-testmap` |
| `property-test-generator` | `/hf-testmap`; `/hf-fuzz` |
| `fuzz-harness-writer` | `/hf-fuzz` |
| `ablation-test-planner` | `/hf-ablate` |
| `mutation-sensitivity-checker` | `/hf-ablate`; `/hf-verify` (ablation-sensitivity gate) |
| `secure-code-review` | `/hf-review`; `/hf-verify` (security-review gate) |
| `observability-planner` | `/hf-plan`; `/hf-ship` (observability checklist) |
| `ci-gate-designer` | `/hf-ship` (generated CI); `/hf-verify` |
| `release-checklist-writer` | `/hf-ship` — the release artifact set |
| `tdd-red-green-refactor` | `/hf-implement`; `/hf-loop` |
| `tdd-workflow` | `/hf-implement`; `/hf-loop` |
| `minimal-diff-editor` | `/hf-implement`; `/hf-bugfix`; `/hf-refactor` |
| `workflow-gates` | `/hf-verify`; `/hf-review`; `/hf-ship` |
| `context-budgeter` | `/hf-next`; `/hf-loop`; `/hf-status`; `/hf-handoff` |
| `failure-log-compressor` | `/hf-implement`; `/hf-loop`; `/hf-verify`; `/hf-bugfix` |
| `handoff-writer` | `/hf-handoff`; `/hf-status` |

## What the v1.0 additions change

> **Not yet shipped.** Target behaviour; see [Current shipped state](#current-shipped-state).

Four capabilities change what a skill is expected to produce, and one changes what a skill may claim.

### Re-planning produces a comparison artifact

`replanning-strategist` no longer stops at the new plan. A re-plan writes the new plan version and a comparison artifact together, or fails without changing the active plan. The comparison enumerates changed assumptions, added, removed, and modified risks, the change in specification coverage, and the impact on the task graph, with every unchanged dimension reported as unchanged rather than omitted. It is computed from the recorded plan structures, not from either document's prose, and it carries the migration steps: which completed work remains valid and which must be redone or abandoned. `architecture-planner` and `dependency-mapper` supply the structural detail the comparison reads.

### Ablation runs at AST level

`ablation-test-planner` targets a named behaviour rather than a text match, and `mutation-sensitivity-checker` judges the result. Ablation now mutates TypeScript and JavaScript through the TypeScript compiler API, and records the mode it used in the result. Other languages report the string-patch fallback mode honestly rather than claiming structural mutation. The gate reads the recorded evidence, so a fallback-mode run is still measurable and still citeable.

### Testing covers the browser slot and multi-repo detection

The test map gains a browser end-to-end slot. `test-library-selector` fills it from the project's configured runner, the runner records evidence like any other gate, and the gate reports setup-required when nothing is configured instead of failing a project that never opted in. A browser automation server is registered where the host supports one, so the model can drive the browser while HyperFlow gates the evidence; browsers are never installed without approval.

In a multi-repository workspace, stack detection runs per registered repository, and `test-library-selector` returns a per-repository tool choice rather than one global answer. Tasks carry a `repo` field, so `edge-case-enumerator`, `fixture-factory`, and the contract and data-model skills produce artifacts that follow repository ownership rather than assuming a single tree.

### Release produces an artifact set

`release-checklist-writer`, `ci-gate-designer`, and `observability-planner` feed the ship artifact set: release notes describing the change history, generated CI that reflects the project's real commands, a rollback plan, a migration checklist, and an observability checklist. Publish, tag, and deploy appear as instructions that run only after an explicit approval — and deploy is denied in every phase, because HyperFlow never deploys.

### Telemetry is measured, not estimated

Telemetry is not a skill's job: events are appended by the plugin, aggregated into a summary, and rendered as a static report inside the project. What the skills must respect is the rule that follows from it — a run that cannot be measured is reported unavailable, never estimated. `workflow-gates` and the token-efficiency skills therefore cite the recorded evidence they were given rather than inventing a score, a count, or a duration.

## Authoring and extending a skill

### Adding a shipped skill

1. **Check it is a skill.** If the content is persona, tone, or permissions, it belongs in an agent. If it is a deterministic operation, it belongs in a tool. Only sequencing, output shape, and quality bar belong here.
2. **Create `src/assets/skills/<name>/SKILL.md`.** The directory name and the frontmatter `name` are the same identifier.
3. **Write the frontmatter.** `name`, a one-line `description` written for selection, and a non-scaffold `status`.
4. **Write the purpose as a problem statement.** One paragraph on the decision the model is about to get wrong.
5. **Write ordered, imperative rules.** Each rule one sentence, one idea, including the prohibitions the skill exists to enforce.
6. **Add output and checklist sections** if the skill produces an artifact or can be self-audited.
7. **Keep it near one screen.** Clear the inventory minimum length, stay in the 40–95 line band, and split anything that covers two phases.
8. **Add the entry to the inventory.** The inventory check asserts the surfaced name set and counts, and fails on a missing, extra, or stub asset. Update this page in the same change.
9. **Name the command it supports.** A skill that no command or capability consumes is either missing a caller or is not a skill.

### Extensions

A skill the PRD does not name is an extension, not a PRD skill. `prd-atomization`, `tdd-workflow`, and `workflow-gates` are the current extensions. An extension must be labelled as one here, must not be counted toward the PRD's 34, and must still carry real content — the inventory check fails on a scaffold marker wherever the skill came from. Record the reason it exists alongside the entry; an extension with no stated reason is a candidate for deletion at the next review.

The `asset-surface` specification requires the packaged set to be exactly the 34 PRD-named skills with no unlisted extras. Retaining extensions therefore needs an explicit allowance in that check rather than a silent exemption; until that allowance is written, the check as specified and the three extension rows in the inventory above disagree.

### A project's own skills

A project that wants guidance HyperFlow does not ship writes its own skill wherever the host discovers it. That skill is the project's: HyperFlow does not register it, does not count it, and does not overwrite it on install or upgrade. Do not copy a packaged HyperFlow skill into the project to modify it — the copy stops receiving fixes the moment the package moves.

### Reviewing a skill change

A skill change is content, and content can regress quietly. Review a new or edited skill against four questions: does the description let the model decide when to load it; is every rule testable by reading the output; does the skill name the artifact it produces and where it goes; and would a competent engineer notice if the skill were removed? If the last answer is no, the skill is restating the obvious and should be deleted or merged.

## Current shipped state

| Area | Released today | Target (v1.0) |
|---|---|---|
| Skill delivery | `npx opencode-hyperflow install` copies 16 skill directories into the project's `.opencode/skills/`, each a `SKILL.md` the host discovers | The plugin registers all skills from packaged content at load; the installer writes agents only and no skill directory is created |
| Skill inventory | 16 skills ship: 13 PRD skills plus the 3 project extensions | 37 skills: the 34 PRD skills plus the same 3 extensions, with the extensions labelled as such |
| Unshipped PRD skills | 21 PRD skills exist only as stubs under `src/templates/skills/`, a tree that is never shipped and is scheduled for deletion; the 34-skill count is not met | All 21 are written into `src/assets/skills/` and registered with the plugin |
| Installed-vs-PRD count | The installed bundle's skill count does not match the PRD's 34, and the previous version of this page presented the 16 installed directories as the intended inventory | The documented, registered, and asserted counts agree: 34 PRD skills, 37 entries with extensions |
| Inventory check | `tests/templates/inventory.test.ts` asserts the stub tree's `status: scaffolded` markers, so a green suite does not mean shipped assets are real | The stub tree and its test are deleted; an inverted check fails on any scaffold marker, missing asset, or extra name |
| Doctor reporting | Doctor clamps the skill count with `Math.max(counts.skills, 34)` (`src/installer/doctor.ts:192`), so it reports 34 even when 16 directories exist | Doctor reports the release version and the registered skill surface, with no fabricated count |
| Skill loading surface | Skills are resolved by directory name under `.opencode/skills/`, `.claude/skills/`, and `.agents/skills/` | Skills resolve from packaged definitions registered by the plugin; project-level skill directories are the project's own concern |
| Plan comparison | `/hf-replan` produces a new plan version; no comparison artifact is written | A deterministic comparison artifact accompanies every re-plan, derived from recorded plan structures, with migration steps |
| Ablation | Behaviour removal is a string-replacement path with no structural mode | AST-level mutation for TypeScript and JavaScript via the TypeScript compiler API, with the string-patch fallback recorded when used |
| Browser end-to-end | No browser test slot and no browser gate | A browser E2E slot in the test map, a recorded run, and an optional gate that reports setup-required when unconfigured |
| Multi-repo | Stack detection and artifacts assume a single repository | A workspace manifest, a `repo` field on tasks, per-repository stack detection and artifacts, and an aggregate report |
| Release artifacts | `/hf-ship` does not exist, so `SHIP_READY` is unreachable | `/hf-ship` writes release notes, CI configuration, a rollback plan, a migration checklist, and an observability checklist, and never deploys |
| Telemetry | No telemetry capture or report | Local-only JSONL events, an aggregated summary, and a static report; unmeasurable metrics reported unavailable |

## See also

- [Agents](agents.md) — the 16 installed agent definitions that load these skills, and why agents remain installed files
- [Commands](commands.md) — the 21 `/hf-*` commands whose phases and preflights decide when a skill is loaded
- [Architecture](architecture.md) — the plugin, kernel, registry, and asset tree that make packaged skill delivery work
- [Tools](tools.md) — the `hf_*` tool surface that turns skill guidance into recorded artifacts
- [Safety](safety.md) — the approvals and permissions that bound what a loaded skill may act on
- [Schemas](schemas.md) — the artifact and state shapes the skills read and write
- [Troubleshooting](troubleshooting.md) — what to check when a skill does not resolve or an asset check fails
- [Complete PRD](opencode_hyperflow_complete_prd.md) — section 13 is the authoritative statement of each skill's purpose and requirements
