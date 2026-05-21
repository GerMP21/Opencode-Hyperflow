# Command Reference

Complete reference for all 21 HyperFlow slash commands.

## Usage

All commands are used within OpenCode:

```bash
opencode

# Then type commands:
/hf-init
/hf-load-prd docs/prd.md
/hf-plan
```

## Command Quick Reference

| Command | Purpose | Phase | Agent |
|---------|---------|-------|-------|
| `/hf-init` | Initialize workflow | → INITIALIZED | @hyper-conductor |
| `/hf-load-prd` | Ingest PRD | → PRD_ATOMIZED | @prd-ingestor |
| `/hf-spec` | Write specifications | → SPEC_DRAFTED | @spec-architect |
| `/hf-clarify` | Resolve questions | Unblocks | @product-interviewer |
| `/hf-plan` | Generate plan | → PLAN_CONFIRMED | @planning-master |
| `/hf-replan` | Replan with feedback | → PLAN_CONFIRMED | @planning-master |
| `/hf-tasks` | Create task graph | → TASKS_READY | @task-slicer |
| `/hf-testmap` | Test strategy | → TEST_STRATEGY_READY | @test-strategist |
| `/hf-implement` | Implement task | → IMPLEMENTED | @build-engineer |
| `/hf-next` | Next ready task | Selection | @hyper-conductor |
| `/hf-loop` | Auto-implement loop | Loop | @hyper-conductor |
| `/hf-verify` | Quality gates | → VERIFIED | @hyper-conductor |
| `/hf-review` | Code review | → SHIP_READY | @review-sentinel |
| `/hf-handoff` | Generate handoff | → HANDOFF_READY | @context-steward |
| `/hf-status` | Show status | Status | @hyper-conductor |
| `/hf-reset` | Reset workflow | Reset | @hyper-conductor |
| `/hf-bugfix` | Bugfix workflow | Workflow | @hyper-conductor |
| `/hf-refactor` | Refactor workflow | Workflow | @hyper-conductor |
| `/hf-ship` | Release prep | Workflow | @release-guardian |
| `/hf-fuzz` | Fuzz testing | Testing | @fuzz-smith |
| `/hf-ablate` | Ablation testing | Testing | @ablation-analyst |

---

## Foundation Commands

### `/hf-init`

Initialize HyperFlow in a project directory.

**Purpose**: Creates `.hyperflow/` state directory, detects stack, generates initial state.

**Usage**:
```
/hf-init
```

**Phase Transition**: `EMPTY` → `INITIALIZED`

**What It Does**:
1. Detects project technology stack
2. Creates `.hyperflow/` directory structure
3. Initializes `state.json`
4. Creates quality gate configuration

**Next Steps**:
- If stack unknown: `/hf-clarify`
- If stack known: `/hf-load-prd`

---

### `/hf-status`

Show current workflow status, phase, and recommended next action.

**Usage**:
```
/hf-status
```

**Output**:
- Current phase
- Active plan (if any)
- Task statistics
- Quality gate status
- Blockers (if any)
- Recommended next command

---

### `/hf-reset`

Reset workflow state.

**Usage**:
```
/hf-reset
```

**Options** (via prompt):
- Soft reset: Clear task status, keep specs/plans
- Task reset: Reset only task progress
- Full reset: Clear everything (requires confirmation)

---

## PRD & Specification Commands

### `/hf-load-prd`

Load and atomize a Product Requirements Document.

**Usage**:
```
/hf-load-prd path/to/prd.md
```

**What It Does**:
1. Parses the PRD markdown
2. Extracts specifications, questions, decisions
3. Creates atomic artifacts in `.hyperflow/`
4. Validates specifications

**Phase Transition**: `STACK_SELECTED` → `PRD_ATOMIZED`

**Example**:
```
/hf-load-prd docs/product-spec.md
```

---

### `/hf-spec`

Write specifications without a PRD.

**Usage**:
```
/hf-spec
```

**When to Use**:
- Starting without formal PRD
- Adding features to existing project
- Creating specs from informal requirements

**Phase Transition**: `INITIALIZED` → `SPEC_DRAFTED`

---

### `/hf-clarify`

Resolve open questions and ambiguities.

**Usage**:
```
/hf-clarify
```

**What It Does**:
1. Lists all open questions
2. Asks user for clarification
3. Converts answers to decisions
4. Updates related specs

**Use When**:
- PRD has ambiguities
- Specifications need clarification
- Technical decisions needed

---

## Planning Commands

### `/hf-plan`

Generate a technical implementation plan.

**Usage**:
```
/hf-plan
```

**Prerequisites**:
- Specifications confirmed
- All blocking questions resolved

**What It Does**:
1. Reads confirmed specifications
2. Generates PLAN-XXXX.md
3. Validates plan coverage
4. Reports effort estimates

**Phase Transition**: `SPEC_CONFIRMED` → `PLAN_CONFIRMED`

---

### `/hf-replan`

Create a new plan version with feedback.

**Usage**:
```
/hf-replan
```

**When to Use**:
- Current plan needs changes
- New requirements emerged
- Technical approach needs adjustment

**Phase Transition**: `PLAN_REJECTED` → `PLAN_CONFIRMED`

---

## Task Commands

### `/hf-tasks`

Generate task dependency graph from plan.

**Usage**:
```
/hf-tasks
```

**What It Does**:
1. Reads active plan
2. Creates tasks.json with dependencies
3. Identifies parallelization opportunities
4. Sets task priorities

**Phase Transition**: `PLAN_CONFIRMED` → `TASKS_READY`

---

### `/hf-testmap`

Generate test strategy and commands.

**Usage**:
```
/hf-testmap
```

**What It Does**:
1. Detects technology stack
2. Selects appropriate test frameworks
3. Generates test commands
4. Creates test-map.json

**Phase Transition**: `TASKS_READY` → `TEST_STRATEGY_READY`

---

### `/hf-next`

Select and prepare the next ready task.

**Usage**:
```
/hf-next
```

**Output**:
- Next ready task ID and title
- Acceptance criteria
- Related specifications
- Suggested implementation approach

---

## Implementation Commands

### `/hf-implement`

Implement a specific task with TDD discipline.

**Usage**:
```
/hf-implement TASK-0001
```

**What It Does**:
1. Reads task acceptance criteria
2. Guides TDD cycle (RED → GREEN → REFACTOR)
3. Enforces repair cap (max 3 attempts)
4. Runs tests to verify

**TDD Cycle**:
1. **RED**: Write failing test
2. **GREEN**: Write minimal code to pass
3. **REFACTOR**: Improve quality

---

### `/hf-loop`

Continuously implement tasks until blocked or complete.

**Usage**:
```
/hf-loop
```

**What It Does**:
Automatically implements ready tasks in sequence:
1. Selects next ready task
2. Implements with TDD
3. Runs verification
4. Repeats until blocked or done

**Stops When**:
- All tasks complete
- Task becomes blocked
- User interrupts
- Tests fail and can't be fixed

---

## Quality Commands

### `/hf-verify`

Run comprehensive quality gates.

**Usage**:
```
/hf-verify
```

**What It Does**:
Runs all quality gates:
- Unit tests
- Type checking
- Linting
- Coverage analysis
- BDD tests
- Fuzz tests
- Security audit
- Spec drift detection

**Phase Transition**: `IMPLEMENTED` → `VERIFIED`

---

### `/hf-review`

Perform structured code review.

**Usage**:
```
/hf-review
```

**What It Does**:
1. Reviews implementation against specs
2. Checks test coverage
3. Runs security audit
4. Assesses code quality
5. Generates review report

**Phase Transition**: `VERIFIED` → `SHIP_READY`

---

### `/hf-handoff`

Generate handoff document.

**Usage**:
```
/hf-handoff
```

**What It Does**:
Creates comprehensive handoff.md with:
- Project overview
- Completed work
- Open items
- Architecture decisions
- Next steps

**Phase Transition**: `SHIP_READY` → `HANDOFF_READY`

---

## Advanced Commands

### `/hf-bugfix`

Execute bugfix workflow with regression testing.

**Usage**:
```
/hf-bugfix
```

**What It Does**:
1. Writes regression test (should fail)
2. Confirms test fails
3. Fixes bug with minimal changes
4. Verifies all tests pass

---

### `/hf-refactor`

Execute behavior-preserving refactoring.

**Usage**:
```
/hf-refactor
```

**What It Does**:
1. Writes characterization tests
2. Establishes behavior baseline
3. Performs refactoring
4. Verifies behavior unchanged

---

### `/hf-ship`

Prepare release artifacts.

**Usage**:
```
/hf-ship
```

**What It Does**:
1. Generates CI/CD workflows
2. Creates release notes
3. Verifies deployment readiness
4. Generates rollback procedures

---

### `/hf-fuzz`

Run fuzz testing.

**Usage**:
```
/hf-fuzz
```

**Modes**:
- Smoke: Quick validation
- Property: Test invariants
- Targeted: Deep testing

---

### `/hf-ablate`

Run ablation testing.

**Usage**:
```
/hf-ablate
```

**What It Does**:
1. Generates code mutations
2. Runs test suite against each
3. Identifies weak tests
4. Generates sensitivity report

---

## Workflow Phase Diagram

```
EMPTY → INITIALIZED → STACK_SELECTED → PRD_CAPTURED → PRD_ATOMIZED
  → SPEC_DRAFTED → SPEC_CONFIRMED → PLAN_DRAFTED → PLAN_CONFIRMED
  → TASKS_READY → TEST_STRATEGY_READY → IMPLEMENTING → IMPLEMENTED
  → VERIFYING → VERIFIED → SHIP_READY → HANDOFF_READY
```

## Agent Assignment

Commands automatically invoke specialized agents:

- **@hyper-conductor**: `/hf-init`, `/hf-status`, `/hf-reset`, `/hf-loop`, `/hf-verify`
- **@prd-ingestor**: `/hf-load-prd`
- **@planning-master**: `/hf-plan`, `/hf-replan`
- **@task-slicer**: `/hf-tasks`
- **@test-strategist**: `/hf-testmap`
- **@build-engineer**: `/hf-implement`
- **@review-sentinel**: `/hf-review`

---

## See Also

- [Architecture Guide](../ARCHITECTURE.md) - How commands work
- [README](../README.md) - Getting started
- [Workflow Examples](../examples/) - Usage examples
