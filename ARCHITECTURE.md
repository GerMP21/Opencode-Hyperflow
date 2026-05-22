# HyperFlow Architecture (OpenCode-Native)

## Core Understanding

**HyperFlow is an OpenCode plugin**, not a standalone system. It extends OpenCode's capabilities through OpenCode's native extension points:
- **Commands** (user-facing slash commands)
- **Agents** (LLM prompt configurations)
- **Tools** (deterministic function implementations)
- **Skills** (reusable workflow instructions)
- **Plugins** (event hooks and custom tool definitions)

## The OpenCode Execution Model

```
User types: "/hf-load-prd docs/prd.md"
    ↓
OpenCode loads command template from .opencode/commands/hf-load-prd.md
    ↓
Template sent to LLM as prompt: "Load and atomize PRD from docs/prd.md..."
    ↓
LLM decides what actions to take based on prompt instructions
    ↓
LLM calls tools: hf_ingest_prd, hf_atomize_prd, hf_write_atomic_spec, etc.
    ↓
Tools execute TypeScript implementations (deterministic logic)
    ↓
Results returned to LLM
    ↓
LLM synthesizes results into user-facing response
    ↓
User sees: "PRD ingested successfully. Created 5 specs, 2 questions."
```

**Key Insight**: The LLM is the orchestrator. TypeScript tools provide deterministic capabilities. Agents are prompt configurations, not code entry points.

## HyperFlow Architecture Components

### 1. Command Layer (User Interface)

**Location**: `.opencode/commands/`

**Purpose**: Define user-facing slash commands (`/hf-*`)

**Structure**:
```markdown
---
description: Load and atomize a PRD document
agent: prd-ingestor
---

Load the PRD from $1 and atomize it into specifications.

Steps:
1. Use hf_ingest_prd to parse the PRD
2. Use hf_atomize_prd to extract atomic specs
3. Use hf_write_atomic_spec for each spec found
4. Report the number of specs, questions, and decisions created
```

**Key Points**:
- Markdown files with YAML frontmatter
- `description`: Shown in command palette
- `agent`: Which agent configuration to use (optional)
- Body: Prompt template sent to LLM
- Arguments: `$1`, `$2`, `$ARGUMENTS` for user input
- Can include shell output with `!`command``
- Can reference files with `@filename`

### 2. Agent Layer (LLM Configuration)

**Location**: `.opencode/agents/`

**Purpose**: Configure specialized LLM instances for different tasks

**Structure**:
```markdown
---
name: prd-ingestor
description: Specialized agent for PRD ingestion and atomization
mode: subagent
temperature: 0.2
permission:
  edit: allow
  bash: deny
---

You are the PRD Ingestor agent. Your job is to break down PRDs into atomic artifacts.

When invoked:
1. Read the PRD file path from context
2. Parse the markdown structure
3. Extract specifications with acceptance criteria
4. Identify ambiguous requirements as questions
5. Record explicit decisions
6. Create atomic artifact files

Always validate specs are testable and complete.
```

**Key Points**:
- Agents are **prompts**, not code
- Configure LLM behavior (temperature, model, permissions)
- Primary agents: User-facing, switched with Tab key
- Subagents: Invoked via `@mention` or by other agents
- The LLM decides when to invoke subagents based on their descriptions
- `mode: primary|subagent|all` determines visibility

### 3. Tool Layer (Deterministic Logic)

**Location**: `.opencode/tools/` (or registered via plugin)

**Purpose**: Implement deterministic operations the LLM can invoke

**Structure**:
```typescript
import { tool } from "@opencode-ai/plugin";

export default tool({
  description: "Ingest a PRD markdown file and extract structured content",
  args: {
    prdPath: tool.schema.string().describe("Path to PRD markdown file"),
    targetDir: tool.schema.string().describe("Target directory for artifacts"),
  },
  async execute(args, context) {
    const { directory, worktree } = context;
    
    // Read PRD file
    const prdContent = await Bun.file(args.prdPath).text();
    
    // Parse and extract sections
    const sections = parsePrd(prdContent);
    
    // Return structured data
    return {
      title: sections.title,
      goals: sections.goals,
      requirements: sections.requirements,
    };
  },
});
```

**Key Points**:
- Tools are **TypeScript/JavaScript** that run deterministically
- Receive arguments from the LLM
- Return structured data back to the LLM
- Access context: directory, worktree, agent, session
- Can perform side effects (file I/O, shell commands via Bun.$)
- Filename becomes tool name (e.g., `hf_ingest_prd.ts` → `hf_ingest_prd` tool)
- Can export multiple tools per file: `export const add = tool(...)` creates `math_add`

### 4. Skill Layer (Reusable Instructions)

**Location**: `.opencode/skills/<name>/SKILL.md`

**Purpose**: Package reusable workflow instructions

**Structure**:
```markdown
---
name: tdd-workflow
description: Test-driven development workflow instructions
---

## TDD Red-Green-Refactor Cycle

### Red Phase
1. Write a failing test that describes the desired behavior
2. Run tests to confirm they fail
3. Verify the failure message is clear

### Green Phase
1. Write the minimal code to make the test pass
2. No refactoring yet, just make it work
3. Run tests to confirm they pass

### Refactor Phase
1. Improve code quality while keeping tests green
2. Look for duplication, naming issues, complexity
3. Run tests after each change to ensure they still pass
```

**Key Points**:
- One folder per skill with `SKILL.md` inside
- Loaded on-demand via the `skill` tool
- Discovered from multiple locations (.opencode/skills/, .claude/skills/, .agents/skills/)
- Name must match directory name
- Frontmatter: name, description, license (optional), compatibility (optional)

### 5. Plugin Layer (Event Hooks & Registration)

**Location**: `.opencode/plugins/`

**Purpose**: Hook into OpenCode lifecycle and register custom tools

**Structure**:
```typescript
import type { Plugin } from "@opencode-ai/plugin";

export const HyperFlowPlugin: Plugin = async ({ project, client, $ }) => {
  return {
    // Hook: Before any tool executes
    "tool.execute.before": async (input, output) => {
      if (input.tool === "bash" && input.args.command.includes("deploy")) {
        output.requiresApproval = true;
      }
    },
    
    // Hook: After session compaction
    "session.compacted": async () => {
      await client.app.log({
        body: { service: "hyperflow", message: "Session compacted" },
      });
    },
    
    // Register custom tools
    tool: {
      hf_validate_workflow: tool({
        description: "Validate current workflow state",
        args: {},
        async execute() {
          return { valid: true };
        },
      }),
    },
  };
};
```

**Key Points**:
- JavaScript/TypeScript modules that export plugin functions
- Receive context: project, client, $ (Bun shell), directory, worktree
- Return hooks object with event handlers
- Can register custom tools via `tool` property
- Can intercept tool execution with `tool.execute.before/after`
- Tools registered via plugin take precedence over built-in tools

## Data Flow: Complete Example

### User Story: Load a PRD

```
Step 1: User Input
─────────────────
User types: "/hf-load-prd docs/product-spec.md"

Step 2: Command Resolution
──────────────────────────
OpenCode finds: .opencode/commands/hf-load-prd.md

Content:
---
description: Load and atomize a PRD document
agent: prd-ingestor
---

Load the PRD from $1. Use hf_ingest_prd to parse it, 
then hf_atomize_prd to extract atomic specs, questions, 
and decisions. Report the results.

Step 3: Prompt Construction
───────────────────────────
OpenCode sends to LLM:

[Agent: prd-ingestor with temperature: 0.2]
[Available Tools: read, write, hf_ingest_prd, hf_atomize_prd, ...]

Load the PRD from docs/product-spec.md. Use hf_ingest_prd 
to parse it, then hf_atomize_prd to extract atomic specs, 
questions, and decisions. Report the results.

Step 4: LLM Decision
────────────────────
LLM thinks: "I need to:
1. First read the PRD to understand it
2. Call hf_ingest_prd to parse it
3. Call hf_atomize_prd to extract artifacts
4. Report results"

Step 5: Tool Execution
──────────────────────
LLM calls: hf_ingest_prd({ prdPath: "docs/product-spec.md" })

Tool executes:
- Reads the markdown file
- Parses frontmatter and sections
- Returns structured data

LLM calls: hf_atomize_prd({ sections: [...] })

Tool executes:
- Extracts specs, questions, decisions
- Creates artifact files
- Returns artifact IDs

Step 6: Response Synthesis
──────────────────────────
LLM receives tool results and formats:

"Successfully loaded PRD 'docs/product-spec.md'.

Created:
- 5 specifications (SPEC-0001 through SPEC-0005)
- 2 open questions (Q-0001, Q-0002)
- 3 decisions (DEC-0001 through DEC-0003)

Next step: Run /hf-clarify to resolve questions."

Step 7: User Output
───────────────────
User sees the formatted response and next steps.
```

## Source Structure

```
src/
├── assets/opencode/     # Assets installed to .opencode/ by the CLI
│   ├── agents/          # 11 agent markdown definitions
│   ├── commands/        # 21 command prompt templates
│   ├── skills/          # 16 skill directories (each with SKILL.md)
│   ├── tools/           # 37 tool TypeScript wrappers
│   └── plugins/         # 7 plugin modules
├── adapters/            # Stack detection, project conventions, test selection
├── core/
│   ├── artifacts/       # ArtifactRepository, atomic writes, ID allocation
│   └── schemas/         # Zod schemas: State, Task, Spec, Plan, TestMap
├── installer/           # installHyperflow, doctor, conflict policy, template renderer
├── tools/               # TypeScript implementations called by tool wrappers
├── workflows/commands/  # Typed command runners: runInitCommand, runPlanCommand, etc.
├── agents/              # TypeScript agent implementations
├── cli.ts               # CLI entry point
└── index.ts             # Package library exports

## Best Practices

### 1. Tools Do, Agents Decide
Tools implement deterministic logic. Agents (LLM via prompts) decide which tools to call and when.

### 2. Keep Tools Focused
Each tool should do one thing well. Compose tools via agent prompts.

### 3. Prompts Over Code
When possible, express logic in agent prompts rather than tool code. Reserve tools for deterministic operations that can't be reliably done by LLM.

### 4. State in Files
Store workflow state in files (`.hyperflow/state.json`), not in memory. Tools read/write state, agents interpret it.

### 5. Validation in Tools
Validate inputs/outputs in tools, not in agents. Tools should fail fast with clear errors.

### 6. Skills for Reuse
Package common patterns as skills. Load them via the skill tool when needed.

### 7. Permissions Matter
Set appropriate tool permissions. Destructive operations should require approval (`"ask"`).

### 8. Context is Key
Tools receive context (directory, worktree, agent, session). Use it to locate files and understand environment.

## Testing Strategy

Tests live in `tests/` and use Vitest. The test suite covers:

- **Workflow commands** (`tests/workflows/`): `runInitCommand`, `runLoadPrdCommand`, `runSpecCommand`, `runStatusCommand`, `runResetCommand`, and all phase-specific commands (plan, tasks, testmap, verify, clarify, review).
- **Core kernel** (`tests/core/workflow/kernel.test.ts`): Phase enforcement, illegal transition rejection, approval gate logic.
- **Installer** (`tests/installer/`): `installHyperflow` conflict policy, idempotency, symlink protection, dry-run, minimal mode, partial-install recovery. Doctor checks: asset counts, state validity, stack status.
- **Tools** (`tests/tools/`): Fuzz runner (smoke/deep modes), ablation analyst (restore-after-ablation).
- **Template inventory** (`tests/templates/`): Agent/command/skill frontmatter validation and count assertions.

All 113 tests pass. Run them with:
```bash
npm test
```

## Installed File Structure

```
.opencode/                         # Installed by: npx opencode-hyperflow install
├── agents/                        # 11 agent prompt configurations
│   ├── hyper-conductor.md         # Primary orchestrator
│   ├── spec-architect.md          # Atomic spec writer
│   ├── prd-ingestor.md            # PRD processing
│   ├── planning-master.md         # Plan generation
│   ├── task-slicer.md             # Task breakdown
│   ├── build-engineer.md          # TDD implementation
│   ├── review-sentinel.md         # Code review
│   ├── test-strategist.md         # Test strategy
│   ├── security-auditor.md        # Security scanning
│   ├── ablation-analyst.md        # Test sensitivity checks
│   └── context-steward.md         # Compact handoffs
├── commands/                      # 21 slash command templates
│   ├── hf-init.md
│   ├── hf-load-prd.md
│   ├── hf-spec.md
│   ├── hf-plan.md / hf-replan.md
│   ├── hf-tasks.md / hf-testmap.md
│   ├── hf-implement.md / hf-loop.md / hf-next.md
│   ├── hf-verify.md / hf-review.md
│   ├── hf-bugfix.md / hf-refactor.md
│   ├── hf-fuzz.md / hf-ablate.md
│   ├── hf-ship.md / hf-handoff.md
│   ├── hf-status.md / hf-reset.md / hf-clarify.md
├── skills/                        # 16 reusable skill directories
│   ├── prd-normalizer/SKILL.md
│   ├── prd-atomizer/SKILL.md
│   ├── acceptance-criteria-writer/SKILL.md
│   ├── task-dag-builder/SKILL.md
│   ├── test-library-selector/SKILL.md
│   ├── aat-test-writer/SKILL.md
│   ├── tdd-red-green-refactor/SKILL.md
│   ├── minimal-diff-editor/SKILL.md
│   ├── context-budgeter/SKILL.md
│   ├── failure-log-compressor/SKILL.md
│   ├── handoff-writer/SKILL.md
│   ├── stack-questionnaire/SKILL.md
│   ├── dependency-questionnaire/SKILL.md
│   ├── prd-atomization/SKILL.md
│   ├── tdd-workflow/SKILL.md
│   └── workflow-gates/SKILL.md
├── tools/                         # 37 tool wrappers (call into npm package)
│   ├── hf_detect_stack.ts
│   ├── hf_prompt_for_stack.ts
│   ├── hf_read_state.ts / hf_write_state.ts
│   ├── hf_ingest_prd.ts / hf_atomize_prd.ts
│   ├── hf_write_atomic_spec.ts / _question.ts / _decision.ts
│   ├── hf_write_plan.ts / hf_activate_plan.ts / hf_validate_plan.ts
│   ├── hf_write_tasks.ts / hf_next_task.ts
│   ├── hf_select_tests.ts / hf_run_tests.ts / hf_parse_failures.ts
│   ├── hf_run_lint.ts / hf_run_typecheck.ts / hf_run_coverage.ts
│   ├── hf_run_fuzz.ts / hf_run_ablation.ts / hf_run_bdd.ts
│   ├── hf_score_quality.ts / hf_security_audit.ts
│   ├── hf_detect_spec_drift.ts / hf_detect_behavior_drift.ts
│   ├── hf_generate_ci.ts / hf_generate_release_notes.ts
│   └── hf_handoff.ts / hf_compact_context.ts / ...
└── plugins/                       # 7 plugin modules
    ├── hyperflow.ts               # Main plugin (hooks + tool registration)
    ├── hyperflow-core.ts          # Workflow state machine
    ├── hyperflow-router.ts        # Command → agent routing
    ├── hyperflow-context.ts       # Token-efficient context packs
    ├── hyperflow-permissions.ts   # Phase-aware permission policy
    ├── hyperflow-checkpoints.ts   # Human approval gates
    └── hyperflow-telemetry.ts     # Workflow performance metrics

.hyperflow/                        # Created on first install / /hf-init
├── state.json                     # Workflow phase, stack, counters, metrics
├── prd/                           # Source PRD + index.json
├── specs/                         # SPEC-*.md atomic specifications
├── questions/                     # Q-*.md open questions
├── decisions/                     # DEC-*.md accepted decisions
├── plans/                         # PLAN-*.md versioned plans
└── verification/                  # Test logs, coverage, security review
```

## Summary

**HyperFlow extends OpenCode with:**
1. **21 Commands** - User-facing `/hf-*` slash commands as prompt templates
2. **11 Agents** - Specialized LLM configurations for each workflow phase
3. **37 Tools** - Deterministic TypeScript implementations the LLM calls
4. **16 Skills** - Reusable workflow instructions loaded on demand
5. **7 Plugin modules** - Event hooks, routing, permission gates, context packs

**The LLM is the orchestrator. HyperFlow provides the capabilities.**

Install with one command, then run `/hf-init` inside OpenCode to begin.

---

*Architecture based on OpenCode documentation (May 2026)*
