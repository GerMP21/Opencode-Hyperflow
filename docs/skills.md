# OpenCode HyperFlow Skills

## What Are Skills?

In OpenCode, a **skill** is a reusable instruction module. Think of it as a playbook that the LLM can load into its working context when it needs guidance on a specific workflow pattern. Skills do not contain executable code. They contain structured prose, rules, checklists, and templates that shape how the LLM thinks and acts during a particular phase of work.

Skills differ from two other extension points in OpenCode:

- **Agents** are LLM configurations. An agent defines temperature, permissions, and a system prompt that establishes a persona. An agent is a *who*. A skill is a *how*.
- **Tools** are deterministic TypeScript functions that perform operations like reading files, running tests, or writing state. A tool is a *what* that executes with guaranteed behavior. A skill is a *how* that guides the LLM's reasoning.

When the LLM encounters a task that matches a skill's domain, it loads that skill via the `skill` tool. The skill's contents are injected into the LLM's context window, giving it a focused set of rules to follow without bloating the default system prompt with every possible workflow.

## How Skills Work

### Storage and Discovery

Skills live in directories under `.opencode/skills/<name>/SKILL.md`. After you run `npx opencode-hyperflow install`, your project receives 16 skill directories, each containing a single `SKILL.md` file. OpenCode discovers skills from multiple locations, including `.opencode/skills/`, `.claude/skills/`, and `.agents/skills/`. The skill name must match its directory name exactly.

Each `SKILL.md` begins with YAML frontmatter:

```yaml
---
name: tdd-workflow
description: Test-Driven Development red-green-refactor cycle guidelines
---
```

The `name` field is the identifier used when loading the skill. The `description` helps the LLM decide whether to invoke the skill based on the current task.

### Loading on Demand

Skills are not loaded automatically at startup. The LLM loads them selectively via the `skill` tool. This keeps the context window lean. When the LLM is about to write tests, it might load `tdd-workflow`. When it is about to edit existing code, it might load `minimal-diff-editor`. When it is about to hand off work to a future session, it loads `handoff-writer`.

Once loaded, the skill's instructions become part of the active prompt context. The LLM follows the rules, templates, and checklists defined in the skill until the task is complete or a different skill is loaded.

### Why This Matters

Without skills, every workflow rule would need to live in the global system prompt or inside individual agent definitions. That would create massive prompts, slow down inference, and make it hard to update specific workflows. Skills modularize expertise. They let HyperFlow ship 16 distinct playbooks without forcing the LLM to memorize all of them at once.

---

## Quick Reference Table

| Skill | Description | When to Use | Primary Agents |
|-------|-------------|-------------|----------------|
| **prd-normalizer** | Converts raw user intent into structured product requirements | User describes a feature informally; no formal PRD exists | @spec-architect, @prd-ingestor |
| **prd-atomizer** | Breaks complete PRD documents into atomic specs, questions, and decisions | A full PRD exists and needs decomposition | @prd-ingestor, @spec-architect |
| **prd-atomization** | Guidelines for breaking down PRDs into atomic specifications | During PRD ingestion to ensure quality atomization | @prd-ingestor |
| **acceptance-criteria-writer** | Produces verifiable acceptance criteria in Given/When/Then, EARS, and checklist formats | Writing or reviewing acceptance criteria for specs | @spec-architect, @test-strategist |
| **task-dag-builder** | Generates atomic dependency-aware task DAGs mapped to specs | Creating implementation tasks from approved specs | @planning-master, @task-slicer |
| **dependency-questionnaire** | Asks dependency questions based on approved specs and detected stack | Stack is known but library and service choices remain | @planning-master |
| **stack-questionnaire** | Asks required stack questions when no project stack is detectable | Project stack is unknown or ambiguous | @hyper-conductor |
| **test-library-selector** | Selects testing tools dynamically from repo conventions and stack | Choosing test frameworks for a new or existing project | @test-strategist |
| **aat-test-writer** | Enforces Arrange/Act/Assert test structure with one primary operation per test | Writing unit or integration tests | @build-engineer, @test-strategist |
| **tdd-workflow** | Test-Driven Development red-green-refactor cycle guidelines | Implementing behavior with TDD discipline | @build-engineer |
| **tdd-red-green-refactor** | Enforces the full TDD loop from failing test through passing refactor | Strict TDD enforcement during implementation | @build-engineer |
| **minimal-diff-editor** | Prevents broad AI rewrites by requiring local patches and preserved APIs | Editing existing code safely | @build-engineer, @review-sentinel |
| **workflow-gates** | Quality gate requirements and enforcement guidelines | Running verification before shipping | @review-sentinel, @security-auditor |
| **context-budgeter** | Selects the minimum useful context for a task or handoff | Building compact context packs for agents or handoffs | @context-steward |
| **failure-log-compressor** | Compresses noisy command and test logs into actionable failure summaries | Debugging after test or build failures | @build-engineer, @ablation-analyst |
| **handoff-writer** | Writes compact continuation state for future HyperFlow sessions | Creating handoff documents between sessions | @context-steward |

---

## Spec and PRD Skills

### prd-normalizer

**Purpose**: Turn informal product intent into a structured product requirements document.

Most projects do not start with a polished PRD. A user might say, "I want a login page with email and password, and it should send a welcome email." The `prd-normalizer` skill instructs the LLM to convert that raw intent into a normalized PRD with eight required sections: Problem, Users, Goals, Functional Requirements, Non-Functional Requirements, Constraints, Non-Goals, and Assumptions.

**When to invoke it**: Use this skill when the user describes a feature in conversation, when only notes or a feature request exist, or when a partial PRD needs structure before atomization can begin.

**What instructions it provides**:
- Preserve the user's terminology and intent.
- Separate facts from assumptions explicitly.
- Convert vague wants into concrete, observable outcomes.
- Mark missing but important information as assumptions or follow-up questions. Do not invent facts silently.
- Exclude implementation details unless the user provided them as constraints.
- Ensure every functional requirement describes behavior a user or external system can observe.

**Example usage scenario**: A user types `/hf-spec` without providing a PRD file. The @spec-architect agent loads `prd-normalizer`, interviews the user briefly, and produces a normalized PRD saved to `.hyperflow/prd/`. That normalized PRD then feeds into `prd-atomizer` for decomposition.

### prd-atomizer

**Purpose**: Decompose a complete, structured PRD into traceable atomic artifacts.

Once a PRD exists, someone needs to break it into pieces small enough to plan, test, and implement. The `prd-atomizer` skill guides the LLM through this decomposition.

**When to invoke it**: Use this skill after a PRD has been ingested or normalized. It runs during `/hf-load-prd` and `/hf-spec` commands.

**What instructions it provides**:
- Produce atomic spec candidates, one per independently testable behavior or constraint.
- Produce atomic question candidates for every blocking unknown.
- Produce atomic decision candidates for every explicit choice already present in the PRD.
- Map every artifact back to its source section, heading, line, or quoted excerpt.
- Assign stable requirement IDs, preserving existing IDs when present.
- Create traceability links between specs, questions, decisions, goals, constraints, and acceptance criteria.
- Split compound requirements connected by "and", "or", multiple actors, or unrelated outcomes.
- Treat unresolved ambiguity as a question, not as an invented requirement.
- Do not add implementation plans, architecture, library choices, or code-level details.

**Example usage scenario**: The PRD for an e-commerce checkout flow contains sections on cart review, payment entry, and order confirmation. The `prd-atomizer` skill guides the LLM to create separate specs for each, plus questions about supported payment providers, plus decisions about guest checkout being allowed.

### prd-atomization

**Purpose**: Provide quality guidelines for the atomization process itself.

While `prd-atomizer` defines the decomposition rules, `prd-atomization` defines the quality standards that the resulting artifacts must meet. It is a companion skill that ensures the output of atomization is usable.

**When to invoke it**: Use this skill alongside `prd-atomizer` when validating that the produced specs, questions, and decisions are high quality.

**What instructions it provides**:
- Specifications must be independently testable, atomic, complete, and traceable.
- Atomic means one feature per spec, implementable in a single task, roughly two to four hours of work.
- Complete means all acceptance criteria are listed, edge cases are identified, and both happy and error paths are covered.
- Traceable means every spec has a source reference in its frontmatter and a unique ID like SPEC-XXXX.
- Questions must state the blocking unknown, why it matters, what it blocks, and possible answers.
- Decisions must document context, the chosen option, consequences, and related specs or questions.
- Acceptance criteria must be specific, measurable, testable with yes/no, and cover edge cases.
- Common mistakes to avoid: vague specs, multiple features in one spec, missing edge cases, implementation details masquerading as requirements, and untestable specs.

**Example usage scenario**: After atomization produces a set of specs, the @prd-ingestor agent loads `prd-atomization` to audit the output against the checklist before saving the artifacts.

### acceptance-criteria-writer

**Purpose**: Convert requirements into acceptance criteria that can be verified by tests, review, or explicit inspection.

Acceptance criteria are the bridge between a spec and a test. This skill teaches the LLM to write criteria in three formats depending on the nature of the requirement.

**When to invoke it**: Use this skill when writing or reviewing acceptance criteria for any spec. It is loaded during spec creation and during test strategy generation.

**What instructions it provides**:
- Use Given/When/Then for user journeys and user-observable behavior.
- Use EARS-style requirements (WHEN, WHILE, IF, WHERE) for precise system obligations.
- Use measurable checklists for constraints and non-functional requirements.
- Every criterion must be pass/fail.
- Include expected empty states, invalid input, permission boundaries, race conditions, and external service failures.
- Avoid implementation language such as component names, database tables, private functions, or libraries.
- Use one behavior per criterion.
- Link criteria to requirement or spec IDs when available.
- Include negative cases, not only happy paths.

**Example usage scenario**: A spec for user registration needs acceptance criteria. The skill guides the LLM to write Given/When/Then scenarios for successful registration, invalid email format, weak password, and duplicate email. It also produces a measurable checklist for performance: "User creation completes in under 500ms."

---

## Planning Skills

### task-dag-builder

**Purpose**: Turn approved specs and plans into an implementation task graph that supports safe sequencing, parallel work, and independent review.

A plan without tasks is just a document. The `task-dag-builder` skill instructs the LLM on how to create a directed acyclic graph of tasks that can be executed in order, with clear dependencies and parallelization opportunities.

**When to invoke it**: Use this skill during `/hf-tasks` or whenever generating tasks from an approved plan.

**What instructions it provides**:
- Each task must be small, testable, independently reviewable, and dependency-aware.
- Every task must map to atomic spec IDs and name the acceptance criteria it satisfies.
- Every task must identify expected tests, test files, or verification commands.
- Create a node for each independently deliverable unit of work.
- Add dependencies only when a task truly cannot start before another completes.
- Prefer parallelizable tasks when dependencies are not required.
- Separate setup, behavior implementation, migration, integration, verification, and documentation when they can be reviewed independently.
- Keep cross-cutting tasks explicit. Do not hide them inside unrelated feature tasks.
- Mark blockers when required specs, decisions, or dependencies are missing.
- Each task should include ID, title, objective, scope, out-of-scope, spec IDs, acceptance criteria IDs, dependencies, expected changed areas, expected tests, review notes, and done criteria.

**Example usage scenario**: A plan for building an API with authentication, CRUD endpoints, and validation becomes a DAG. The database schema task has no dependencies. The auth middleware task depends on the schema. The CRUD endpoints depend on the middleware. Three endpoint tasks have no dependencies on each other and can be parallelized.

### dependency-questionnaire

**Purpose**: Ask targeted dependency questions after stack selection when specs imply external services, libraries, or infrastructure choices that are not yet decided.

A stack tells you the language and framework. It does not tell you which ORM, auth library, or payment provider to use. This skill prevents the LLM from guessing.

**When to invoke it**: Use this skill after `/hf-init` or stack detection, when the plan or specs imply choices about libraries, services, or infrastructure.

**What instructions it provides**:
- Ask only dependency questions implied by specs, constraints, risks, or the selected stack.
- Explain which spec, task, or plan section each question blocks.
- Offer known project conventions or existing dependencies as options when detected.
- Allow "use existing convention", "no preference", or "defer" when safe.
- Do not ask about dependencies unrelated to the current feature or plan.
- Record explicit answers as decisions.
- Common areas to probe: authentication library, ORM, validation library, queue system, payment provider, email provider, object storage, and observability tools.

**Example usage scenario**: After detecting a Node.js/Express stack, the skill guides the LLM to ask whether the user prefers Prisma or TypeORM, which auth strategy to use, and whether Stripe is the payment provider. The answers become DEC-XXXX artifacts.

### stack-questionnaire

**Purpose**: Ask required stack questions when repository inspection and provided requirements do not reveal the technology stack.

HyperFlow can auto-detect many stacks, but greenfield projects or ambiguous repos need explicit answers. This skill structures those questions.

**When to invoke it**: Use this skill when `hf_detect_stack` returns unknown or ambiguous results, or when the user explicitly requests a stack different from what was detected.

**What instructions it provides**:
- Ask for primary language, backend framework, frontend framework, runtime, package manager, database, API style, deployment target, and testing preference.
- Ask only questions needed to unblock stack selection.
- Group questions into one concise questionnaire.
- Provide common options when helpful.
- Allow "none", "not applicable", or "no preference" answers.
- Explain that answers become stack decisions for planning.
- Do not assume defaults for consequential choices when no evidence exists.

**Example usage scenario**: A user runs `/hf-init` in an empty directory. No package.json, no source files. The @hyper-conductor loads `stack-questionnaire`, presents nine questions, and records the answers as the project's stack profile.

---

## Testing Skills

### test-library-selector

**Purpose**: Choose appropriate testing tools without imposing unnecessary dependencies or ignoring existing project conventions.

Different projects have different testing ecosystems. Adding Jest to a Vitest project creates friction. This skill ensures the LLM respects what is already there.

**When to invoke it**: Use this skill during `/hf-testmap` or whenever defining the test strategy for a project or feature.

**What instructions it provides**:
- Choose testing tools in this priority order: existing repo conventions, existing dependencies, user-declared stack, framework defaults, minimal ecosystem standard, and finally user override.
- For TypeScript/JavaScript, prefer existing Vitest/Jest/Node test runner; otherwise Vitest for app or library code. Use Playwright for browser E2E, Supertest or framework-native tools for HTTP.
- For Python, prefer existing pytest or unittest; otherwise pytest.
- For Go, use `go test` standard library. Avoid adding frameworks unless the repo already uses them.
- For Java, respect Maven or Gradle conventions. Prefer existing JUnit or TestNG.
- For Rust, prefer built-in `cargo test` workflows.
- Return selected tools by test level, evidence for the choice, commands to run, config files or package scripts used, alternatives rejected and why, and any unresolved stack questions.

**Example usage scenario**: A project already has `vitest.config.ts` and `@playwright/test` in devDependencies. The skill guides the LLM to select Vitest for unit tests and Playwright for E2E, rather than suggesting Jest or Cypress.

### aat-test-writer

**Purpose**: Enforce Arrange/Act/Assert test structure with one primary operation per test.

Tests that mix setup, multiple actions, and scattered assertions are hard to read and debug. This skill teaches the LLM to write clean, structured tests.

**When to invoke it**: Use this skill whenever writing unit or integration tests, especially during `/hf-implement` and `/hf-loop`.

**What instructions it provides**:
- Arrange: set up fixtures, inputs, mocks, environment, database state, and expected values.
- Act: perform one operation that represents the behavior under test.
- Assert: verify the observable behavior, state change, output, event, or error.
- Keep the Act section to one primary operation.
- Avoid multiple unrelated Acts in one test.
- Use descriptive test names that state the behavior and condition.
- Keep assertions focused on the behavior being tested.
- Do not assert private implementation details when public behavior is available.
- Prefer deterministic fixtures and explicit inputs.
- Split tests when setup, action, or assertions cover unrelated behaviors.

**Example usage scenario**: Writing a test for user login. Arrange creates a user record. Act submits the login form. Assert checks the response status and session cookie. A separate test handles the invalid password case with its own Arrange/Act/Assert.

### tdd-workflow

**Purpose**: Guide the LLM through the Test-Driven Development red-green-refactor cycle.

TDD is a discipline, not a syntax. This skill provides the full playbook for writing failing tests first, making them pass with minimal code, and then refactoring safely.

**When to invoke it**: Use this skill during any implementation phase where TDD is the chosen methodology, particularly during `/hf-implement` and `/hf-loop`.

**What instructions it provides**:
- Phase 1, Red: understand the requirement, write the test first, make it fail, verify the failure message explains what is missing.
- Phase 2, Green: write minimal code just enough to pass, no refactoring yet, run the test, confirm it passes.
- Phase 3, Refactor: clean up duplication and names, run tests frequently, keep tests green, commit when done.
- Test characteristics: one concept per test, descriptive name, clear assertion, fast execution under 100ms ideally.
- Green phase guidelines: do not worry about elegance, hardcode if needed temporarily, copy-paste is acceptable since refactoring follows.
- Refactoring targets: duplicate code, unclear names, long functions, complex conditionals, comments explaining code.
- TDD rules: no production code without a failing test, tests must be independent, tests must be fast, one assert per test concept, test behavior not implementation.
- When stuck: break complex tests into smaller ones, ask for clarification if requirements are unclear, check if the test is testing the wrong thing if it cannot be made to pass.

**Example usage scenario**: The LLM is implementing a password validator. It loads `tdd-workflow`, writes a test for "rejects passwords under 8 characters", watches it fail, adds the minimum length check, watches it pass, then refactors the validation logic into a clean function while keeping the test green.

### tdd-red-green-refactor

**Purpose**: Enforce the full TDD loop with strict reporting requirements.

This skill is a stricter sibling to `tdd-workflow`. It focuses on loop discipline and requires the LLM to report evidence at each step.

**When to invoke it**: Use this skill when strict TDD enforcement is needed, such as during critical feature implementation or when the user explicitly requests full loop discipline.

**What instructions it provides**:
- Write the failing test: add the smallest test that expresses the next required behavior.
- Confirm failure: run the test and verify it fails for the expected reason.
- Write minimal code: implement only enough production code to pass the failing test.
- Confirm pass: run the test and verify it passes.
- Refactor: improve structure, names, duplication, or readability without changing behavior.
- Confirm pass again: rerun tests after refactoring.
- Rules: do not write production behavior before a failing test exists, do not skip failure confirmation, do not broaden implementation beyond the active test and spec, do not refactor while tests are red, keep each loop small.
- Link tests to spec IDs or acceptance criteria when possible.
- Reporting format: RED (command, expected failure, observed failure), GREEN (command, passing result), REFACTOR (files changed, reason, command, passing result).

**Example usage scenario**: During `/hf-implement`, the @build-engineer agent loads both `tdd-workflow` and `tdd-red-green-refactor`. After each loop, the agent reports the RED/GREEN/REFACTOR evidence to the user, creating an audit trail of TDD discipline.

---

## Quality Skills

### minimal-diff-editor

**Purpose**: Keep changes focused, reviewable, and safe by preventing broad AI rewrites.

One of the most common complaints about AI-assisted coding is that the AI rewrites entire files, changes formatting everywhere, and breaks unrelated code. This skill prevents that.

**When to invoke it**: Use this skill whenever editing existing code, especially during `/hf-implement`, `/hf-bugfix`, and `/hf-refactor`.

**What instructions it provides**:
- Prefer local patches over whole-file rewrites.
- Do not reformat unrelated files.
- Preserve public APIs unless the requirement explicitly demands a breaking change.
- Preserve existing naming, indentation, error handling, import style, and file organization.
- Explain every modified file and why it changed.
- Do not combine unrelated cleanup with feature or bugfix work.
- Do not move code unless movement is necessary for the task.
- Editing process: identify the smallest files and symbols needed, read surrounding code before editing, patch only the relevant block, run focused verification, review the diff for accidental formatting or unrelated changes.
- For every changed file, state what changed, why it was necessary, which spec or acceptance criterion it supports, and which verification command covered it.

**Example usage scenario**: A bug requires changing one line in a validation function. The skill prevents the LLM from also reformatting the entire file, renaming unrelated variables, or moving imports around. The resulting diff contains exactly one meaningful change.

### workflow-gates

**Purpose**: Define quality gate requirements and enforcement guidelines for every phase transition in the HyperFlow lifecycle.

HyperFlow is phase-driven. You cannot ship before verifying, and you cannot verify before implementing. This skill codifies what must be true at each gate.

**When to invoke it**: Use this skill during `/hf-verify`, `/hf-review`, and `/hf-ship`, or whenever assessing whether the project is ready to advance to the next phase.

**What instructions it provides**:
- Pre-planning gates: stack must be known, specs must be atomic, open questions must be resolved.
- Pre-implementation gates: plan must be approved, task graph must exist, test strategy must be ready.
- Pre-ship gates: unit tests pass, typecheck passes, lint passes, coverage meets threshold, BDD scenarios pass, fuzz tests pass, ablation tests are sensitive, security review passes, no spec drift detected.
- Critical gates that must never be bypassed: unitTestsPass, typecheckPasses, securityReviewPasses, specDrift.
- Standard gates that should pass but can be bypassed with documented justification and explicit user approval.
- Gate failure response: identify the failing gate, diagnose root cause, fix the underlying issue, re-run verification, document if bypassed.
- Quality score calculation with weights: test coverage 25%, type safety 20%, lint quality 15%, spec coverage 20%, behavior stability 20%. Grade thresholds: A >= 90%, B >= 80%, C >= 70%, D >= 60%, F < 60%. Goal is to maintain A or B for production code.

**Example usage scenario**: Before `/hf-ship`, the @review-sentinel loads `workflow-gates`, runs all verification tools, calculates the quality score, and reports a B grade with one failing lint gate. The user fixes the lint issues, re-runs verification, and achieves an A grade.

---

## Token Efficiency Skills

### context-budgeter

**Purpose**: Keep prompts compact while preserving enough information to act correctly.

LLMs have context limits. Sending the entire project history, all specs, and full logs on every turn wastes tokens and degrades performance. This skill teaches the LLM to build minimal but sufficient context packs.

**When to invoke it**: Use this skill when preparing context for a subagent, when building a handoff, or when the conversation is approaching context limits.

**What instructions it provides**:
- Prefer relevant atomic specs over all specs.
- Prefer active plan sections over all plans.
- Prefer diffs over full files.
- Prefer failure summaries over raw logs.
- Prefer task-specific files over the whole repository.
- Prefer current decisions over superseded discussion.
- Prefer indexes and IDs over copied long documents.
- Build context packs with: current phase and task, relevant spec IDs and acceptance criteria, required decisions and unresolved questions, active plan excerpt, changed or target files, focused failure summary if applicable, commands already run and results, and one next action.
- Exclude unrelated specs, stale plan versions, raw conversation history, full logs, generated output noise, and files not needed for the active task.

**Example usage scenario**: A subagent is summoned to fix a failing test. Instead of sending the entire codebase, the @context-steward loads `context-budgeter` and sends only the relevant spec, the test file, the implementation file, and a compressed failure summary. The subagent fixes the bug with minimal context.

### failure-log-compressor

**Purpose**: Turn long, noisy command and test logs into concise debugging context without losing the facts needed for the next repair attempt.

A failing test suite can produce thousands of lines of output. Pasting that into the LLM context wastes tokens and buries the actual error. This skill extracts what matters.

**When to invoke it**: Use this skill after any test, build, or lint failure, especially during `/hf-implement`, `/hf-verify`, and `/hf-bugfix`.

**What instructions it provides**:
- Always produce: failing command, failing files, failing assertions, likely root cause, suggested next action.
- Optionally include: exit code, relevant stack frame, observed versus expected, attempts already made, log path.
- Compression rules: keep the first meaningful error and the final failure summary, remove repeated stack frames, progress bars, install noise, unrelated warnings, and duplicated errors, preserve exact file paths, line numbers, assertion messages, command names, and exit codes, separate primary failure from cascading failures, identify uncertainty honestly using "likely" when root cause is inferred.

**Example usage scenario**: A CI run fails with 500 lines of Jest output. The skill guides the LLM to compress it to: "Failing command: npm test. Failing files: src/validator.test.ts:42. Failing assertions: expected 8 but received 7. Likely root cause: minimum length check off by one. Suggested next action: inspect validator.ts line 15."

### handoff-writer

**Purpose**: Create or update a handoff document that lets a future session continue without prior conversation context.

Conversations with LLMs have limits. When context is exhausted or when work spans multiple sessions, a handoff document preserves state. This skill defines what belongs in that document.

**When to invoke it**: Use this skill during `/hf-handoff`, after every phase, after every completed task, after every blocker, and before context exhaustion.

**What instructions it provides**:
- Update after every phase, every completed task, every blocker, and before context exhaustion.
- Required contents: current HyperFlow phase, active plan version and status, relevant accepted decisions and consequences, completed task IDs with outcomes and evidence, pending tasks with next ready work and dependencies, changed files with paths and reasons, test commands run and results, compressed failure summaries, and one concrete next action.
- Writing rules: be compact but complete enough for continuation, prefer IDs and links over copying entire specs or plans, separate facts from recommendations, include blockers and unresolved questions prominently, do not include unrelated conversation history, update existing handoff state instead of appending duplicate stale sections.

**Example usage scenario**: A user has been implementing features for an hour. Context is running low. The @context-steward loads `handoff-writer`, updates `.hyperflow/handoff.md` with the current phase (IMPLEMENTING), the three completed tasks, the two pending tasks, the files changed, and the next action: "Implement TASK-0004: add email validation to the registration form." The next session starts fresh and knows exactly what to do.

---

## The Skill Loading Mechanism

Skills are loaded through OpenCode's built-in `skill` tool. When an agent or the primary LLM decides it needs specialized guidance, it invokes the tool with the skill name. OpenCode resolves the skill name to a directory, reads the `SKILL.md` file, and appends its contents to the active prompt context.

The loading process follows these steps:

1. **Resolution**: OpenCode searches for a directory matching the skill name under `.opencode/skills/`, `.claude/skills/`, and `.agents/skills/`. The first match wins.
2. **Validation**: The frontmatter is parsed. The `name` field must match the directory name. The `description` is used for skill discovery but does not affect loading.
3. **Injection**: The body of `SKILL.md` is injected into the LLM context. This typically happens as a system message or as part of the prompt prefix.
4. **Scope**: The skill remains active for the current task or until a different skill is loaded. It does not persist across unrelated tool calls unless the LLM explicitly reloads it.

Skills can reference each other. An agent might load `tdd-workflow` and `aat-test-writer` simultaneously when writing tests, since the two skills complement each other. The LLM decides which combination is appropriate based on the task at hand.

Because skills are plain markdown files, they are easy to version control, diff, and review. They require no compilation, no build step, and no runtime dependencies beyond OpenCode's skill discovery mechanism.

---

## How to Create a Custom Skill

Creating a custom skill for your project or for HyperFlow is straightforward.

### Step 1: Create the Directory

Create a folder under `.opencode/skills/` with the name of your skill:

```bash
mkdir -p .opencode/skills/my-custom-skill
```

### Step 2: Write the SKILL.md

Create `SKILL.md` inside the directory with YAML frontmatter and structured instructions:

```markdown
---
name: my-custom-skill
description: Brief description of what this skill guides
---

## Purpose

Explain when and why to use this skill.

## Rules

1. First rule the LLM must follow.
2. Second rule the LLM must follow.
3. Third rule with examples if needed.

## Templates

Provide any templates the LLM should use.

## Quality Checklist

- [ ] Check that the output meets criterion one.
- [ ] Check that the output meets criterion two.
```

### Step 3: Use the Skill

The LLM will discover the skill automatically based on its description. You can also explicitly load it by name:

```
skill(name="my-custom-skill")
```

### Best Practices for Custom Skills

- **Keep it focused**: A skill should cover one workflow or one decision area. Do not combine TDD guidance with deployment guidance in the same skill.
- **Use clear headings**: The LLM scans the skill for relevant sections. Use descriptive headings like "When to Use", "Rules", "Templates", and "Checklist".
- **Include examples**: Concrete examples help the LLM understand the expected output format.
- **Write checklists**: End every skill with a quality checklist. The LLM uses these to self-audit its work.
- **Match the style**: Follow the same frontmatter and section structure used by HyperFlow's built-in skills. Consistency makes skills easier to maintain.
- **Version with git**: Since skills are plain markdown, commit them to your repository. This makes them available to every team member and every CI environment.
- **Do not duplicate agents**: If the guidance is about persona or tone, put it in an agent definition. If it is about process or structure, put it in a skill.

### Example: A Custom API Design Skill

```markdown
---
name: api-design-guide
description: Guidelines for designing RESTful endpoints consistent with project conventions
---

## Purpose

Use this skill when designing new API endpoints to ensure consistency with existing patterns.

## Rules

- Use plural nouns for resource paths (`/users`, not `/user`).
- Use kebab-case for multi-word paths (`/user-profiles`).
- Return 201 for successful creation, 204 for successful deletion.
- Include a `Location` header on 201 responses.
- Use problem details (RFC 7807) for error responses.

## Checklist

- [ ] Path follows naming conventions.
- [ ] HTTP method is appropriate for the operation.
- [ ] Status codes match the convention document.
- [ ] Error response includes type, title, and detail.
```

Place this in `.opencode/skills/api-design-guide/SKILL.md`, and any agent designing an API will have access to your team's conventions.

---

*This document covers the 16 skills shipped with OpenCode HyperFlow v0.1.0. Skills are living documents. Update them as your team's conventions evolve.*
