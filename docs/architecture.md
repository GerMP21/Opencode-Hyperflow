# Architecture Guide

Overview of OpenCode HyperFlow system architecture and components.

## System Overview

HyperFlow is a structured workflow automation system built on top of OpenCode. It transforms software specifications into executable plans while enforcing quality gates and safety constraints.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           OpenCode HyperFlow                                 │
├─────────────────────────────────────────────────────────────────────────────┤
│  CLI Layer        │  Command Router  │  Workflow Kernel  │  Tool Layer     │
│  (src/cli/)       │  (src/core/)     │  (src/core/)      │  (src/tools/)   │
├───────────────────┴──────────────────┴───────────────────┴─────────────────┤
│                           Core Components                                    │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐    │
│  │   Schemas    │  │   Artifact   │  │    State     │  │   Scheduler  │    │
│  │   (Zod)      │  │  Repository  │  │   Machine    │  │              │    │
│  └──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘    │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐    │
│  │  Permissions │  │  Checkpoints │  │   Adapters   │  │  Installer   │    │
│  │   & Gates    │  │   & Backup   │  │ (Stack/Test) │  │              │    │
│  └──────────────┘  └──────────────┘  └──────────────┘  └──────────────┘    │
├─────────────────────────────────────────────────────────────────────────────┤
│                           Durable State                                      │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌────────────┐            │
│  │ state.json │  │  specs/    │  │ questions/ │  │ decisions/ │            │
│  └────────────┘  └────────────┘  └────────────┘  └────────────┘            │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌────────────┐            │
│  │   plans/   │  │ tasks.json │  │ test-map   │  │ handoff.md │            │
│  └────────────┘  └────────────┘  └────────────┘  └────────────┘            │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Module Boundaries

### CLI Layer (`src/cli/`)

Entry point for all user interactions.

**Responsibilities**:
- Parse command-line arguments
- Route commands to handlers
- Format output (text/JSON)
- Handle errors gracefully

**Key Files**:
- `index.ts`: Main entry point
- Command handlers dispatch to workflow layer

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

Command implementations.

#### Commands (`src/workflows/commands/`)

21 command implementations:
- Foundation: `init`, `status`, `reset`
- MVP: `load-prd`, `spec`, `clarify`, `plan`, `replan`, `tasks`, `testmap`, `implement`, `next`, `loop`, `verify`, `review`, `handoff`
- v0.2: `bugfix`, `refactor`, `ship`
- v0.3: `fuzz`, `ablate`

**Command Structure**:
```typescript
interface Command {
  execute(options: Options): Promise<Result>;
}
```

Each command:
1. Reads current state
2. Validates preconditions via kernel
3. Performs operation
4. Updates state via kernel
5. Writes artifacts
6. Returns structured result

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

### Templates (`src/templates/`)

Source templates for OpenCode assets.

**Inventory**:
- 16 agents (`src/templates/agents/`)
- 21 commands (`src/templates/commands/`)
- 34 skills (`src/templates/skills/`)
- 36 tools (`src/templates/tools/`)
- 6 plugins (`src/templates/plugins/`)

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

HyperFlow is distributed as an npm package:

```
opencode-hyperflow/
├── dist/               # Compiled TypeScript
├── templates/          # OpenCode asset templates
├── README.md
├── docs/
├── package.json
└── CHANGELOG.md
```

**Installation Methods**:
1. Global: `npm install -g opencode-hyperflow`
2. Local: `npm install --save-dev opencode-hyperflow`
3. One-off: `npx opencode-hyperflow`

**Runtime Requirements**:
- Node.js 20+
- Target project directory
- Git (recommended)
