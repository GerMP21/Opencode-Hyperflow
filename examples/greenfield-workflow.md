# Example: Greenfield Project Workflow with OpenCode

Complete walkthrough of starting a new project with HyperFlow as an OpenCode plugin.

## Scenario

You're building a new task management API from scratch. You have a PRD document and want to follow HyperFlow's structured workflow.

## Prerequisites

- OpenCode CLI installed
- Node.js 20+ installed
- Git repository initialized
- Product requirements document (PRD)
- opencode-hyperflow installed in project

## Installation

```bash
# Create project directory
mkdir task-api
cd task-api
git init

# Install HyperFlow
npm install opencode-hyperflow

# Copy OpenCode assets
cp -r node_modules/opencode-hyperflow/.opencode ./
cd .opencode && npm install && cd ..
```

## Step-by-Step Workflow

### Step 1: Start OpenCode

```bash
opencode
```

### Step 2: Initialize Project

```
/hf-init
```

**Expected Output**:
```
✓ HyperFlow initialized
✓ Stack detected: TypeScript, Node.js
✓ Created .hyperflow/state.json
✓ Created quality gates configuration
⚠ Stack question created: Q-0001
```

**State**: `EMPTY` → `INITIALIZED`

### Step 3: Answer Stack Question

Since stack detection returned unknown, resolve it:

```
/hf-clarify
```

**When prompted, answer**:
- Q-0001: "TypeScript with Express, using Vitest for testing"

**What happens**:
- Q-0001 marked as resolved
- DEC-0001 created with stack information
- Stack set to: TypeScript, Express, Vitest

**Verify**:
```
/hf-status
```

**State**: `STACK_UNKNOWN` → `STACK_SELECTED`

### Step 4: Load Product Requirements

```
/hf-load-prd docs/prd.md
```

**Expected Output**:
```
✓ PRD ingested: docs/prd.md
✓ Created PRD source: .hyperflow/prd/source.md
✓ Extracted 5 specs:
  - SPEC-0001: User authentication
  - SPEC-0002: Task creation
  - SPEC-0003: Task listing
  - SPEC-0004: Task updates
  - SPEC-0005: Task deletion
✓ Created 2 questions:
  - Q-0002: Authentication method?
  - Q-0003: Pagination limit?
```

**State**: `STACK_SELECTED` → `PRD_ATOMIZED`

### Step 5: Resolve Ambiguity

Answer the clarification questions:

```
/hf-clarify
```

**When prompted, answer**:
- Q-0002: "JWT tokens with 24h expiration"
- Q-0003: "Default 20 items per page, max 100"

**What happens**:
- Q-0002 and Q-0003 marked as resolved
- DEC-0002 and DEC-0003 created with answers
- Specs updated with related decisions

### Step 6: Confirm Specifications

Review specs are ready for planning:

```
/hf-status
```

**Should show**: All specs confirmed, no blocking questions

**State**: `PRD_ATOMIZED` → `SPEC_CONFIRMED`

### Step 7: Generate Plan

```
/hf-plan
```

**Expected Output**:
```
✓ Plan created: PLAN-0001
✓ Architecture documented
✓ Risks identified
✓ 5 specifications mapped
✓ 2 decisions incorporated

Review: .hyperflow/plans/PLAN-0001.md
```

**Review the plan**, then:

**State**: `SPEC_CONFIRMED` → `PLAN_CONFIRMED`

### Step 8: Generate Task Graph

```
/hf-tasks
```

**Expected Output**:
```
✓ Task graph created: 8 tasks
✓ Dependencies mapped

Tasks:
  - TASK-0001: Setup Express server (ready)
  - TASK-0002: Implement JWT authentication (blocked: TASK-0001)
  - TASK-0003: Create task model (blocked: TASK-0001)
  - TASK-0004: POST /tasks endpoint (blocked: TASK-0003)
  - TASK-0005: GET /tasks endpoint (blocked: TASK-0003)
  - TASK-0006: PATCH /tasks/:id endpoint (blocked: TASK-0003)
  - TASK-0007: DELETE /tasks/:id endpoint (blocked: TASK-0003)
  - TASK-0008: Input validation (blocked: TASK-0004, TASK-0005)
```

**State**: `PLAN_CONFIRMED` → `TASKS_READY`

### Step 9: Generate Test Map

```
/hf-testmap
```

**Expected Output**:
```
✓ Test map generated
✓ Stack: TypeScript, Express, Vitest

Commands:
  unit: npm run test:unit
  integration: npm run test:integration
  coverage: npm run test:coverage
  lint: npm run lint
  typecheck: npm run typecheck
```

**State**: `TASKS_READY` → `TEST_STRATEGY_READY`

### Step 10: Implement Tasks

Start with first task:

```
/hf-implement TASK-0001
```

**Process**:
1. Agent loads task context
2. Writes failing test for Express server
3. Runs test (expects failure)
4. Generates minimal code to pass
5. Refactors for quality
6. Updates task status

**Expected Output**:
```
✓ Task TASK-0001: Setup Express server
✓ Wrote failing test
✓ Implemented server
✓ All tests passing
✓ Refactored for quality
✓ Task completed
```

### Step 11: Continue Implementation

Option A: Individual tasks
```
/hf-next
/hf-implement TASK-0002
/hf-implement TASK-0003
```

Option B: Auto-implement loop
```
/hf-loop
```

**State**: `TEST_STRATEGY_READY` → `IMPLEMENTING` → `IMPLEMENTED`

### Step 12: Verify Quality

After all tasks complete:

```
/hf-verify
```

**Expected Output**:
```
Running quality gates...

✓ Lint: passed
✓ Type check: passed
✓ Unit tests: passed (42 tests)
✓ Integration tests: passed (12 tests)
✓ Coverage: 87% (threshold: 80%)
✓ Security review: passed

Overall: PASSED
```

**State**: `IMPLEMENTED` → `VERIFIED`

### Step 13: Review

```
/hf-review
```

**Review covers**:
- Spec compliance
- Test coverage
- Code quality
- Security
- Maintainability

**State**: `VERIFIED` → `SHIP_READY`

### Step 14: Ship

Generate release artifacts:

```
/hf-ship
```

**Expected Output**:
```
✓ All quality gates passed
✓ Generated CI config: .github/workflows/ci.yml
✓ Generated release notes
✓ Generated rollback plan

Ready to deploy!
```

### Step 15: Handoff

Generate final handoff document:

```
/hf-handoff
```

**Creates**: `.hyperflow/handoff.md` with:
- Project summary
- Completed tasks
- Architecture decisions
- Test commands
- Deployment instructions

**State**: `SHIP_READY` → `HANDOFF_READY`

## Summary

You have successfully:
1. ✅ Initialized HyperFlow in a greenfield project
2. ✅ Ingested and atomized a PRD
3. ✅ Resolved ambiguities through decisions
4. ✅ Generated an implementation plan
5. ✅ Created a task dependency graph
6. ✅ Implemented all tasks with TDD discipline
7. ✅ Verified quality gates
8. ✅ Generated release artifacts
9. ✅ Created comprehensive handoff documentation

## Timeline

Typical timeline for this workflow:
- Setup: 5 minutes
- PRD ingestion + clarification: 10-30 minutes
- Planning + tasks: 10-15 minutes
- Implementation: 2-8 hours (depends on complexity)
- Verification + review: 15 minutes
- Ship + handoff: 10 minutes

**Total**: Half day to 2 days for MVP

## Tips

1. **Commit at each phase**: `git add .hyperflow/ && git commit -m "Phase: SPEC_CONFIRMED"`
2. **Review specs before planning**: Catch issues early
3. **Use /hf-loop carefully**: Monitor for blocked tasks
4. **Don't skip /hf-verify**: Quality gates catch issues early
5. **Keep PRD updated**: Reflect changes in decisions

## See Also

- [Bugfix Workflow](bugfix-workflow.md) - Fix production bugs
- [Refactor Workflow](refactor-workflow.md) - Safe refactoring
