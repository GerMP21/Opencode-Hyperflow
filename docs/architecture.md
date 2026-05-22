# Architecture Guide

Overview of OpenCode HyperFlow system architecture and components.

## System Overview

HyperFlow is a structured workflow automation system built on top of OpenCode. It transforms software specifications into executable plans while enforcing quality gates and safety constraints.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           OpenCode HyperFlow                                 │
├─────────────────────────────────────────────────────────────────────────────┤
│  CLI / Installer  │  Workflow Kernel  │  Tool Layer     │  OpenCode Assets  │
│  (src/cli.ts,     │  (src/workflows/  │  (src/tools/,   │  (.opencode/      │
│   src/installer/) │   src/core/)      │  src/adapters/) │   agents/         │
│                   │                   │                 │   commands/       │
│                   │                   │                 │   skills/tools/)  │
├───────────────────┴───────────────────┴─────────────────┴───────────────────┤
│                           Core Components                                    │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐    │
│  │   Schemas    │  │   Artifact   │  │    State     │  │   Scheduler  │    │
│  │   (Zod)      │  │  Repository  │  │   Machine    │  │              │    │
│  └──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘    │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐    │
│  │  Permissions │  │  Checkpoints │  │   Adapters   │  │  Template    │    │
│  │   & Gates    │  │   & Backup   │  │ (Stack/Test) │  │  Renderer    │    │
│  └──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘    │
├─────────────────────────────────────────────────────────────────────────────┤
│                           Durable State (.hyperflow/)                        │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌────────────┐            │
│  │ state.json │  │  specs/    │  │ questions/ │  │ decisions/ │            │
│  └────────────┘  └────────────┘  └────────────┘  └────────────┘            │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌────────────┐            │
│  │   plans/   │  │ tasks.json │  │ test-map   │  │ handoff.md │            │
│  └────────────┘  └────────────┘  └────────────┘  └────────────┘            │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Module Boundaries

### CLI / Installer Layer (`src/cli.ts`, `src/installer/`)

Entry point for the `npx opencode-hyperflow` command — installs, uninstalls, and diagnoses HyperFlow.

**Responsibilities**:
- Parse CLI arguments (`install`, `uninstall`, `doctor`)
- Copy HyperFlow assets to `.opencode/` with managed-file markers
- Register the plugin in project `opencode.json`
- Initialize `.hyperflow/` directory structure and initial state
- Run doctor checks reporting asset counts and state validity

**Key Files**:
- `src/cli.ts`: Main CLI entry point (compiled to `dist/cli.js`, the `bin` target)
- `src/installer/install.ts`: `installHyperflow()` — conflict policy, managed markers, `.hyperflow/` init
- `src/installer/doctor.ts`: `runDoctor()` — checks asset counts, state validity, stack status
- `src/installer/template-renderer.ts`: Renders assets with `hyperflow-managed version=1` markers
- `src/installer/conflict-policy.ts`: Determines create/skip/overwrite/conflict decision per file

### Core Layer (`src/core/`)

Central business logic and domain models.

#### Schemas (`src/core/schemas/`)

Type definitions and validation for all artifacts.

**Key Schemas**:
- `State`: Workflow state and project metadata
- `SpecFrontmatter`: Specification metadata
- `Task`: Task definition and status
- `QualityGate`: Quality gate configuration

**Features**:
- Zod runtime validation
- TypeScript type inference
- JSON Schema generation
- Migration support

#### Artifact Repository (`src/core/artifacts/`)

Durable storage for all HyperFlow artifacts.

**Responsibilities**:
- Atomic file writes
- Deterministic ID allocation
- Filename-ID consistency validation
- Backup creation
- Lock management

**Key Classes**:
- `ArtifactRepository`: Main repository interface
- `LockManager`: File locking for concurrent access

#### Workflow Kernel (`src/core/workflow/`)

Central orchestrator for all workflow operations.

**Responsibilities**:
- Phase transition validation
- Blocker resolution
- Permission enforcement
- Checkpoint creation
- Audit logging

**Key Classes**:
- `WorkflowKernel`: Main orchestrator
- `PhaseValidator`: Valid phase transitions
- `PermissionChecker`: Approval gate logic

#### State Machine (`src/core/schemas/transitions.ts`)

Valid workflow phase transitions.

```
EMPTY → INITIALIZED → STACK_UNKNOWN/STACK_SELECTED
  → PRD_CAPTURED → PRD_ATOMIZED → SPEC_DRAFTED → SPEC_CONFIRMED
  → PLAN_DRAFTED → PLAN_CONFIRMED → TASKS_READY → TEST_STRATEGY_READY
  → IMPLEMENTING → IMPLEMENTED → VERIFYING → VERIFIED
  → SHIP_READY → HANDOFF_READY
```

**Illegal Transitions**:
- Cannot jump from `SPEC_DRAFTED` to `IMPLEMENTED`
- Cannot plan with unresolved blocking questions
- Cannot implement without confirmed specs

### Workflow Layer (`src/workflows/`)

TypeScript implementations of every `/hf-*` workflow command.

#### Commands (`src/workflows/commands/`)

11 command runner functions (tested — 113 tests passing):
- `runInitCommand` — creates `.hyperflow/` structure, detects stack, writes initial state
- `runLoadPrdCommand` — ingests PRD, creates atomic specs/questions/decisions
- `runSpecCommand` — creates atomic specs from freeform text
- `runStatusCommand` — reads state and reports phase, blockers, next action
- `runResetCommand` — soft/task/full reset modes with backup
- `runPlanCommand` — creates PLAN-*.md from confirmed specs
- `runTasksCommand` — generates tasks.json dependency graph
- `runTestmapCommand` — selects test framework and writes test-map.json
- `runVerifyCommand` — runs quality gates and writes quality report
- `runClarifyCommand` — resolves questions into decisions
- `runReviewCommand` — structured review writing verification/review.md

**Command Structure**:
```typescript
interface Command {
  execute(options: Options): Promise<Result>;
}
```

Each command:
1. Reads current state via `ArtifactRepository`
2. Validates preconditions via workflow kernel
3. Performs operation using `src/tools/` functions
4. Updates state via kernel
5. Writes artifacts to `.hyperflow/`
6. Returns structured, typed result

### Tool Layer (`src/tools/`)

Deterministic utility functions.

**Tool Categories**:
- Stack detection: `hf_detect_stack`, `hf_prompt_for_stack`
- PRD processing: `hf_ingest_prd`, `hf_atomize_prd`
- Spec management: `hf_write_atomic_spec`, `hf_validate_specs`
- Planning: `hf_write_plan`, `hf_validate_plan`, `hf_activate_plan`
- Tasks: `hf_write_tasks`, `hf_next_task`, `hf_update_task`
- Testing: `hf_select_tests`, `hf_run_tests`, `hf_parse_failures`
- Quality: `hf_run_lint`, `hf_run_typecheck`, `hf_run_coverage`
- Advanced: `hf_run_fuzz`, `hf_run_ablation`, `hf_score_quality`

### Adapters (`src/adapters/`)

Ecosystem-specific integrations.

#### Stack Detection (`src/adapters/stack-detection.ts`)

Detects project technology stack:
- Language (TypeScript, Python, Go, Rust)
- Framework (Express, FastAPI, React)
- Package manager (npm, pip, cargo)
- Testing framework (Vitest, pytest, go test)

#### Test Selection (`src/adapters/test-selection.ts`)

Maps detected stack to test commands:
```typescript
interface TestSelection {
  unit: string | null;      // e.g., "npm test"
  integration: string | null;
  coverage: string | null;  // e.g., "npm run coverage"
  lint: string | null;      // e.g., "npm run lint"
  typecheck: string | null; // e.g., "npm run typecheck"
}
```

### Installer (`src/installer/`)

HyperFlow installation and management.

#### Install (`src/installer/install.ts`)

Installs OpenCode assets and initializes `.hyperflow/`.

**Features**:
- Dry-run support (`--dry-run`)
- Conflict detection and resolution
- Backup before overwrite
- Partial install recovery

#### Doctor (`src/installer/doctor.ts`)

Diagnostics for HyperFlow installation.

**Checks**:
- OpenCode configuration
- Installed asset counts
- State file validity
- Git repository status
- Stack detection

### OpenCode Assets (`src/assets/opencode/`)

Source templates for all installed OpenCode assets. Copied to `.opencode/` by the installer with `hyperflow-managed version=1` markers.

**Inventory**:
- 11 agents (`src/assets/opencode/agents/`)
- 21 commands (`src/assets/opencode/commands/`)
- 16 skills (`src/assets/opencode/skills/`)
- 37 tools (`src/assets/opencode/tools/`)
- 7 plugins (`src/assets/opencode/plugins/`)

## Data Flow

### Initialization Flow

```
CLI: init command
  ↓
Install HyperFlow assets
  ↓
Create state.json (INITIALIZED)
  ↓
Detect stack
  ↓
Create test-map.json
  ↓
Create quality-gates.json
  ↓
Create handoff.md
  ↓
Generate stack question (if unknown)
  ↓
Return InitCommandResult
```

### PRD Ingestion Flow

```
CLI: load-prd command
  ↓
Read PRD markdown file
  ↓
Copy to .hyperflow/prd/source.md
  ↓
Generate section index
  ↓
Extract atomic specs
  → Create .hyperflow/specs/SPEC-*.md
  ↓
Extract questions
  → Create .hyperflow/questions/Q-*.md
  ↓
Extract decisions
  → Create .hyperflow/decisions/DEC-*.md
  ↓
Update state.json (PRD_ATOMIZED)
  ↓
Return LoadPrdCommandResult
```

### Planning Flow

```
CLI: plan command
  ↓
Validate: no blocking questions
  ↓
Read confirmed specs and decisions
  ↓
Generate plan content
  ↓
Create .hyperflow/plans/PLAN-*.md
  ↓
Update active-plan.md mirror
  ↓
Update state.json activePlanId
  ↓
Update state.json (PLAN_CONFIRMED)
  ↓
Return PlanCommandResult
```

### Implementation Flow

```
CLI: implement command
  ↓
Validate phase (TEST_STRATEGY_READY or later)
  ↓
Load task context
  ↓
If non-scaffolding task:
  → Write failing test
  → Run test (expect failure)
  ↓
Apply implementation
  ↓
Run tests
  → Success: mark task passed
  → Failure: attempt repair (max 3)
  → 3 failures: mark blocked
  ↓
Update tasks.json
  ↓
Update handoff.md
  ↓
Return ImplementCommandResult
```

## Component Interactions

### Workflow Kernel Interactions

```
Command
  ↓
WorkflowKernel.execute()
  ├── Validate phase transition
  ├── Check permissions
  ├── Resolve blockers
  └── Append audit event
  ↓
Execute command logic
  ↓
WorkflowKernel.updateState()
  ├── Validate new state
  └── Append audit event
  ↓
Return result
```

### Artifact Repository Interactions

```
Command
  ↓
ArtifactRepository.readState()
  ├── Read state.json
  └── Validate against schema
  ↓
Command logic
  ↓
ArtifactRepository.writeState()
  ├── Validate state
  ├── Create backup
  ├── Atomic write
  └── Verify write
  ↓
Return result
```

## Security Model

### Permission Gates

| Operation | Required Approval |
|-----------|-------------------|
| Install overwrite | `--force` flag |
| Full reset | `--approve` flag |
| Delete files | `delete-files` approval |
| Migration | `migration` approval (major versions) |
| Deploy | `deploy` approval |
| Behavior change | `refactor-behavior-change` approval |

### Safety Guarantees

1. **No silent overwrites**: All file writes check for conflicts
2. **Backup before change**: Destructive operations create backups
3. **Dry-run support**: Install and dangerous ops support preview
4. **Immutable artifacts**: Plans and decisions are append-only
5. **Audit trail**: Every mutation is logged

## Performance Considerations

### File I/O

- Atomic writes prevent corruption
- Lock files enable safe concurrency
- Lazy loading of large artifacts
- Rotatable verification logs

### State Management

- State is read once per command
- Incremental updates minimize writes
- Caching at repository layer

### Task Scheduling

- Dependency graph enables parallelization
- File overlap detection prevents conflicts
- Priority-based task selection

## Extension Points

### Adding New Commands

1. Create command file in `src/workflows/commands/`
2. Define options and result interfaces
3. Implement execute function
4. Add CLI routing
5. Add template in `src/templates/commands/`
6. Register in installer

### Adding New Tools

1. Create tool file in `src/tools/`
2. Export deterministic function
3. Add template in `src/templates/tools/`
4. Update tool index

### Adding New Adapters

1. Create adapter in `src/adapters/`
2. Implement detection/selection logic
3. Update test selection matrix
4. Add fixture for testing

## Testing Strategy

### Unit Tests

- Schema validation
- Tool functions
- Adapter logic

### Integration Tests

- Command workflows
- Artifact repository
- State transitions

### Fixture Tests

- Empty project
- Existing OpenCode project
- Conflicting install
- Corrupt state
- MVP workflow
- Bugfix workflow
- Refactor workflow

## Deployment Architecture

HyperFlow is distributed as an npm package. The primary usage is one-off execution via `npx` or `bunx`.

```
opencode-hyperflow/                     # npm package root
├── dist/                               # Compiled TypeScript (tsc output)
│   ├── cli.js                          # bin entry point
│   ├── index.js                        # library exports
│   ├── installer/                      # installer module
│   ├── tools/                          # tool implementations
│   ├── core/                           # schemas, artifacts, kernel
│   ├── adapters/                       # stack/test detection
│   ├── workflows/                      # workflow command runners
│   └── assets/opencode/                # copied assets (agents/commands/skills/tools/plugins)
├── src/                                # TypeScript source
├── tests/                              # Vitest test suite (113 tests)
├── docs/                               # Wiki documentation
├── README.md
└── package.json
```

**Installation**:
```bash
npx opencode-hyperflow install    # Install to current project
bunx opencode-hyperflow install   # Same with Bun
npx opencode-hyperflow install --global  # Install to ~/.config/opencode
```

**Runtime Requirements**:
- Node.js 20+
- OpenCode CLI installed
- A project directory (git recommended)
