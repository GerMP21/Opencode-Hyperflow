# OpenCode HyperFlow

Structured workflow automation for OpenCode. HyperFlow extends OpenCode with comprehensive software development lifecycle management—from PRD ingestion through deployment with strict quality gates and TDD discipline.

## Overview

HyperFlow is an **OpenCode plugin** that provides structured workflow automation. It turns software specifications into executable plans, manages quality gates, and guides implementation with Test-Driven Development discipline.

### Key Concept

```
User → OpenCode Command → LLM Orchestration → HyperFlow Tools → Results
```

The LLM orchestrates the workflow using HyperFlow's deterministic tools for:
- PRD ingestion and atomization
- Planning and task breakdown
- TDD implementation guidance
- Quality gate enforcement
- Security auditing
- And much more

## Installation

### One-command install (Recommended)

```bash
npx opencode-hyperflow install
```

Or with Bun:

```bash
bunx opencode-hyperflow install
```

This single command:
1. Copies all agent, command, skill, and tool assets to `.opencode/` in your project
2. Creates the `.hyperflow/` artifact directories
3. Registers `opencode-hyperflow` as a plugin in your `opencode.json`
4. Verifies the installation

### Global install (available in all projects)

```bash
npx opencode-hyperflow install --global
```

### Verify installation

```bash
npx opencode-hyperflow doctor
```

### Uninstall

```bash
npx opencode-hyperflow uninstall
```

### Local install (before publishing)

When developing HyperFlow itself, or testing from a local clone before publishing, you can install directly from the repo without npm.

#### Option A: Build and run the CLI directly

Build the package, then point `node` at the compiled CLI:

```bash
# Clone and build
git clone https://github.com/anomalyco/opencode-hyperflow.git
cd opencode-hyperflow
npm install
npm run build

# In your target project, install from the local build:
cd /path/to/your-project
node /path/to/opencode-hyperflow/dist/cli.js install
node /path/to/opencode-hyperflow/dist/cli.js doctor
```

#### Option B: npm link (global dev install)

Make the package available globally from your local checkout:

```bash
# In the cloned repo
cd opencode-hyperflow
npm install
npm run build
npm link

# Now in any project directory:
opencode-hyperflow install
opencode-hyperflow doctor

# When done developing:
npm unlink -g opencode-hyperflow
```

The `npm link` creates a global symlink, so running `opencode-hyperflow` in any terminal invokes your local build. Rebuild after code changes with `npm run build`.

#### Option C: pack and install from tarball

Simulate what `npm publish` produces by packing into a `.tgz` file and installing from it:

```bash
# In the cloned repo
cd opencode-hyperflow
npm run build
npm pack                         # produces opencode-hyperflow-0.1.0.tgz

# In your target project
cd /path/to/your-project
npm install /path/to/opencode-hyperflow/opencode-hyperflow-0.1.0.tgz
npx opencode-hyperflow install
```

This is the closest simulation of a real `npm install opencode-hyperflow`. The package appears in `node_modules` with its `bin` entry available via `npx`.

#### Option D: Bun build and bunx (if using Bun)

```bash
# In the cloned repo
cd opencode-hyperflow
bun install
npm run build

# In your target project:
cd /path/to/your-project
bun run /path/to/opencode-hyperflow/dist/cli.js install
```

#### Verifying a local install

Regardless of which method you use, verify with:

```bash
npx opencode-hyperflow doctor
```

Expected output: all checks pass, and the asset counts should match (11 agents, 21 commands, 16 skills, 37 tools, 7 plugins).

### Requirements

- Node.js 20 or higher
- OpenCode CLI installed (`opencode auth login` after install)
- A project directory (git repository recommended)

## Quickstart

### The 5-Minute OpenCode Workflow

```bash
# 1. Navigate to your project
cd your-project

# 2. Start OpenCode
opencode

# 3. Initialize HyperFlow
/hf-init

# 4. Load a PRD
/hf-load-prd docs/product-spec.md

# 5. Generate a plan
/hf-plan

# 6. Create tasks
/hf-tasks

# 7. Start implementing
/hf-loop

# 8. Verify quality
/hf-verify

# 9. Ship it
/hf-ship
```

## How It Works

HyperFlow provides three layers of OpenCode integration:

### 1. Commands (`/hf-*`)

User-facing slash commands that trigger workflow steps:

- `/hf-init` - Initialize workflow in project
- `/hf-load-prd` - Ingest and atomize PRDs
- `/hf-plan` - Generate technical plans
- `/hf-implement` - TDD-guided implementation
- `/hf-verify` - Run quality gates
- And 16 more...

### 2. Agents

Specialized AI agents for different tasks:

- **@hyper-conductor** - Primary workflow orchestrator
- **@spec-architect** - Convert intent into atomic specs
- **@prd-ingestor** - PRD processing specialist
- **@planning-master** - Plan generation
- **@task-slicer** - Task breakdown expert
- **@build-engineer** - TDD implementation guide
- **@review-sentinel** - Code reviewer
- **@test-strategist** - Test strategy designer
- **@security-auditor** - Security scanning
- **@ablation-analyst** - Test sensitivity verification
- **@context-steward** - Compact project memory and handoffs

Invoke agents with `@agent-name` or they're automatically called by commands.

### 3. Tools

Deterministic tools the LLM uses to execute workflow steps:

- `hf_detect_stack` - Auto-detect project technology stack
- `hf_ingest_prd` - Parse PRD documents
- `hf_atomize_prd` - Break PRD into atomic specs/questions/decisions
- `hf_write_plan` - Generate implementation plans
- `hf_run_tests` - Execute test suites
- `hf_score_quality` - Assess code quality
- `hf_security_audit` - Scan for vulnerabilities
- And 30 more...

## Commands Reference

All 21 commands are implemented in v1.

| Command | Purpose | Phase Transition |
|---------|---------|------------------|
| `/hf-init` | Initialize HyperFlow, detect stack | → INITIALIZED |
| `/hf-load-prd` | Ingest PRD into atomic artifacts | → PRD_ATOMIZED |
| `/hf-spec` | Write specifications without PRD | → SPEC_DRAFTED |
| `/hf-clarify` | Resolve questions into decisions | Unblocks planning |
| `/hf-plan` | Generate plan from specs | → PLAN_CONFIRMED |
| `/hf-replan` | Create new plan version | → PLAN_CONFIRMED |
| `/hf-tasks` | Build task dependency graph | → TASKS_READY |
| `/hf-testmap` | Generate test strategy | → TEST_STRATEGY_READY |
| `/hf-implement` | Implement task with TDD | → IMPLEMENTED |
| `/hf-next` | Select next ready task | Task selection |
| `/hf-loop` | Auto-implement until blocked | Loop mode |
| `/hf-verify` | Run all quality gates | → VERIFIED |
| `/hf-review` | Structured code review | → SHIP_READY |
| `/hf-handoff` | Generate handoff document | → HANDOFF_READY |
| `/hf-status` | Show current state | Status check |
| `/hf-reset` | Reset workflow state | Reset |
| `/hf-bugfix` | Regression-first bugfix workflow | Task selection |
| `/hf-refactor` | Behavior-preserving refactoring | Task selection |
| `/hf-ship` | Generate release artifacts | → SHIP_READY |
| `/hf-fuzz` | Fuzz/property testing | Verification |
| `/hf-ablate` | Ablation sensitivity checks | Verification |

## Workflow Phases

HyperFlow enforces a structured development workflow:

```
EMPTY → INITIALIZED → STACK_SELECTED → PRD_CAPTURED → PRD_ATOMIZED
  → SPEC_DRAFTED → SPEC_CONFIRMED → PLAN_DRAFTED → PLAN_CONFIRMED
  → TASKS_READY → TEST_STRATEGY_READY → IMPLEMENTING → IMPLEMENTED
  → VERIFYING → VERIFIED → SHIP_READY → HANDOFF_READY
```

Each phase has defined entry criteria and quality gates. The workflow kernel prevents illegal transitions.

## Project Structure

After running `npx opencode-hyperflow install`, your project will have:

```
your-project/
├── opencode.json              # Registers opencode-hyperflow plugin
├── .opencode/                 # HyperFlow OpenCode assets
│   ├── package.json          # Plugin dependencies
│   ├── agents/               # 11 agent definitions
│   │   ├── hyper-conductor.md
│   │   ├── spec-architect.md
│   │   ├── prd-ingestor.md
│   │   ├── planning-master.md
│   │   ├── task-slicer.md
│   │   ├── build-engineer.md
│   │   ├── review-sentinel.md
│   │   ├── test-strategist.md
│   │   ├── security-auditor.md
│   │   ├── ablation-analyst.md
│   │   └── context-steward.md
│   ├── commands/             # 21 command templates
│   │   ├── hf-init.md
│   │   ├── hf-load-prd.md
│   │   ├── hf-plan.md
│   │   ├── hf-implement.md
│   │   ├── hf-verify.md
│   │   └── ... (16 more)
│   ├── skills/               # 16 reusable skills
│   │   ├── tdd-workflow/
│   │   ├── prd-atomization/
│   │   ├── prd-normalizer/
│   │   ├── prd-atomizer/
│   │   ├── acceptance-criteria-writer/
│   │   ├── task-dag-builder/
│   │   ├── test-library-selector/
│   │   ├── aat-test-writer/
│   │   ├── tdd-red-green-refactor/
│   │   ├── minimal-diff-editor/
│   │   ├── context-budgeter/
│   │   ├── failure-log-compressor/
│   │   ├── handoff-writer/
│   │   ├── stack-questionnaire/
│   │   ├── dependency-questionnaire/
│   │   └── workflow-gates/
│   ├── tools/                # 37 deterministic tools
│   │   ├── hf_detect_stack.ts
│   │   ├── hf_ingest_prd.ts
│   │   ├── hf_atomize_prd.ts
│   │   ├── hf_write_plan.ts
│   │   ├── hf_run_tests.ts
│   │   └── ... (32 more)
│   └── plugins/              # 7 plugin modules
│       ├── hyperflow.ts      # Main plugin entry point
│       ├── hyperflow-core.ts
│       ├── hyperflow-router.ts
│       ├── hyperflow-context.ts
│       ├── hyperflow-permissions.ts
│       ├── hyperflow-checkpoints.ts
│       └── hyperflow-telemetry.ts
│
└── .hyperflow/               # HyperFlow state (created on init)
    ├── state.json            # Workflow state
    ├── prd/                  # PRD documents
    ├── specs/                # Atomic specifications (SPEC-*.md)
    ├── questions/            # Open questions (Q-*.md)
    ├── decisions/            # Accepted decisions (DEC-*.md)
    ├── plans/                # Versioned plans (PLAN-*.md)
    ├── verification/         # Test logs and evidence
    └── handoff.md            # Compact continuation state
```

## Key Features

| Feature | Description |
|---------|-------------|
| **Structured PRD Ingestion** | Convert product requirements into atomic specs, questions, and decisions |
| **Clarification Workflow** | Block on ambiguity until resolved through explicit decisions |
| **Versioned Planning** | Plans are immutable artifacts; replanning creates new versions |
| **Task Graph** | Dependency-aware task breakdown with parallelization hints |
| **Dynamic Test Selection** | Auto-detect test framework and generate appropriate commands |
| **TDD Enforcement** | Implementation requires failing tests first |
| **Quality Gates** | Lint, typecheck, unit tests, coverage, BDD, security, fuzzing |
| **Repair Cap** | Max 3 repair attempts before marking task blocked |
| **Safety-First** | No silent overwrites, approval gates for destructive actions |
| **Deterministic IDs** | SPEC-0001, TASK-0001, etc. for traceability |

## Architecture

HyperFlow follows the OpenCode-native execution model:

```
User types /hf-command
    ↓
OpenCode loads command template
    ↓
Template sent to LLM as prompt
    ↓
LLM decides which tools to call
    ↓
Tools execute deterministic logic
    ↓
Results returned to LLM
    ↓
LLM synthesizes response
    ↓
User sees formatted output
```

**Key insight**: The LLM is the orchestrator. HyperFlow provides deterministic tools that the LLM invokes.

### Components

- **Commands**: Prompt templates in `.opencode/commands/`
- **Agents**: LLM configurations in `.opencode/agents/`
- **Tools**: Deterministic TypeScript in `.opencode/tools/`
- **Skills**: Reusable instructions in `.opencode/skills/`
- **Plugin**: Lifecycle hooks in `.opencode/plugins/`

See [ARCHITECTURE.md](ARCHITECTURE.md) for detailed architecture documentation.

## Safety Model

HyperFlow operates with safety-first principles:

1. **No Silent Overwrites**: Conflicting files detected and refused by default
2. **Approval Gates**: Destructive operations require explicit approval
3. **Backup Before Write**: All overwrites create backups first
4. **Immutable Plans**: Once activated, plans are immutable
5. **TDD Discipline**: Implementation requires failing tests first
6. **Repair Cap**: Max 3 repair attempts prevent infinite loops
7. **Quality Gates**: Must pass before shipping

## Examples

See the `examples/` directory for workflow examples:

- [Greenfield Workflow](examples/greenfield-workflow.md): Starting a new project
- [Bugfix Workflow](examples/bugfix-workflow.md): Fixing production bugs safely
- [Refactor Workflow](examples/refactor-workflow.md): Behavior-preserving changes

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): Complete architecture and execution model

## Troubleshooting

| Issue | Solution |
|-------|----------|
| "Command not found" | Ensure you ran `npx opencode-hyperflow install` in your project |
| "Tool not available" | Verify `opencode-hyperflow` is in your `opencode.json` plugin list |
| "Blocked by unresolved questions" | Run `/hf-clarify` to resolve questions |
| "Illegal phase transition" | Run `/hf-status` to see current phase and valid next action |
| Tests fail after implementation | Check `.hyperflow/verification/` for logs |
| Installation conflicts | Run `npx opencode-hyperflow install --force` to overwrite user-modified files |
| Doctor shows warnings | Stack unknown is expected until `/hf-init` is run inside OpenCode |

## Development

### Project Structure

```
opencode-hyperflow/
├── src/
│   ├── assets/opencode/     # Assets installed to .opencode/ (agents, commands, skills, tools, plugins)
│   ├── adapters/            # Stack detection, project conventions, test selection
│   ├── core/
│   │   ├── artifacts/       # ArtifactRepository, atomic writes, ID allocation
│   │   └── schemas/         # Zod schemas for state, tasks, specs, plans
│   ├── installer/           # install, uninstall, doctor, conflict policy, template renderer
│   ├── tools/               # TypeScript tool implementations (called by .opencode/tools/ wrappers)
│   ├── workflows/commands/  # Workflow command runners (runInitCommand, runPlanCommand, etc.)
│   ├── agents/              # Agent TypeScript implementations
│   ├── cli.ts               # CLI entry point (install / doctor / uninstall)
│   └── index.ts             # Package library exports
├── tests/                   # Test suites (113 tests, 26 files)
├── scripts/
│   └── copy-assets.js       # Copies src/assets/ to dist/assets/ after tsc
└── dist/                    # Compiled output (generated by npm run build)
```

### Building

```bash
npm install
npm run build
```

### Testing

```bash
npm test
npm run test:watch
```

### Release Check

```bash
npm run release:check
```

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make changes with tests
4. Run `npm run release:check` to verify
5. Submit a pull request

## NPM Package (Standalone Usage)

While HyperFlow is designed as an OpenCode plugin, it can also be used as a standalone NPM package:

```bash
npm install opencode-hyperflow
```

```typescript
import { hf_ingest_prd, hf_atomize_prd } from 'opencode-hyperflow';

const result = await hf_ingest_prd({
  targetDir: '.',
  prdPath: 'docs/prd.md'
});
```

See [src/tools/](src/tools/) for available functions.

## License

MIT License. See LICENSE file for details.

## Version

Current version: 0.1.0 (v1 MVP complete)

See [CHANGELOG.md](CHANGELOG.md) for release history.

### v1 MVP Coverage

| Component | Count | Status |
|-----------|-------|--------|
| Agents | 11 | ✓ All implemented |
| Commands | 21 | ✓ All implemented |
| Skills | 16 | ✓ All implemented |
| Tools | 37 | ✓ All implemented |
| Plugins | 7 | ✓ All implemented |
| Workflow commands | 11 | ✓ All tested |
| Tests | 113 | ✓ All passing |

---

**Built for OpenCode** | [Documentation](ARCHITECTURE.md) | [Issues](https://github.com/anomalyco/opencode-hyperflow/issues)
