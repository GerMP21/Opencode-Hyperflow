# Example: Refactor Workflow with OpenCode

Complete walkthrough of safe, behavior-preserving refactoring using HyperFlow.

## Scenario

Your task service has grown complex. The task controller is 800 lines with duplicated validation logic. You want to refactor without changing behavior.

## Prerequisites

- OpenCode with HyperFlow plugin
- Existing HyperFlow project
- All tests currently passing
- Clear refactoring goal

## The Problem

**Current State**:
```
src/controllers/taskController.ts (800 lines)
- createTask() - 150 lines
- getTasks() - 100 lines
- updateTask() - 200 lines
- deleteTask() - 150 lines
- Duplicated validation in each method
- Mixed business logic and HTTP handling
```

**Goal**: Extract validation and business logic into separate modules.

## Step-by-Step Refactor Workflow

### Step 1: Check Current State

```
/hf-status
```

**Verify**:
- Phase: VERIFIED or SHIP_READY
- All tests passing
- No blockers

### Step 2: Start Refactor Workflow

```
/hf-refactor
```

**Agent (@hyper-conductor)** guides you through:

1. **Identify refactoring target** - taskController.ts
2. **Write characterization tests** - Capture current behavior
3. **Establish baseline** - All tests pass
4. **Perform refactoring** - Extract modules
5. **Verify behavior unchanged** - Tests still pass
6. **Document changes** - Update architecture

**Expected Output**:
```
✓ Refactoring target: src/controllers/taskController.ts
✓ Characterization tests written
✓ Baseline established: All tests passing
✓ Refactoring completed:
  - Created src/services/taskService.ts
  - Created src/validators/taskValidator.ts
  - Simplified src/controllers/taskController.ts to 200 lines
✓ All tests passing (behavior preserved)
✓ Code quality improved
```

### Step 3: Characterization Tests

Before refactoring, the agent writes tests that document current behavior:

```typescript
// tests/characterization/task-controller.test.ts
describe('TaskController behavior', () => {
  test('createTask validates input', async () => {
    // Documents current validation behavior
  });
  
  test('getTasks returns paginated results', async () => {
    // Documents current pagination behavior
  });
  
  test('updateTask rejects invalid updates', async () => {
    // Documents current update behavior
  });
});
```

These tests ensure behavior doesn't change during refactoring.

### Step 4: Refactoring Steps

The agent guides through incremental refactoring:

**Step 4a: Extract Validator**
```typescript
// src/validators/taskValidator.ts
export function validateTaskInput(data: unknown): TaskInput {
  // Extracted from controller
}
```

**Step 4b: Extract Service**
```typescript
// src/services/taskService.ts
export class TaskService {
  async createTask(input: TaskInput): Promise<Task> {
    // Business logic extracted from controller
  }
}
```

**Step 4c: Simplify Controller**
```typescript
// src/controllers/taskController.ts (now 200 lines)
export class TaskController {
  constructor(private taskService: TaskService) {}
  
  async createTask(req: Request, res: Response) {
    const input = validateTaskInput(req.body);
    const task = await this.taskService.createTask(input);
    res.json(task);
  }
}
```

### Step 5: Continuous Verification

After each refactoring step:

```
/hf-verify
```

**Must show**:
```
✓ Characterization tests: passing
✓ Unit tests: passing
✓ Integration tests: passing
✓ Behavior: Unchanged
```

### Step 6: Final Review

```
/hf-review
```

**Review covers**:
- Behavior preservation verified
- Code quality improved
- No functional changes
- Tests still meaningful

### Step 7: Complete Refactoring

```
/hf-verify
```

**Final verification**:
```
✓ All quality gates passed
✓ Characterization tests: passing
✓ Behavior: Preserved
✓ Code quality: Improved
✓ No regressions
```

## What Was Achieved

**Before**:
```
src/controllers/taskController.ts (800 lines)
- Duplicated validation
- Mixed concerns
- Hard to test
- Hard to maintain
```

**After**:
```
src/controllers/taskController.ts (200 lines)
- HTTP handling only
- Delegates to services
- Easy to test

src/services/taskService.ts (400 lines)
- Business logic
- Reusable
- Testable

src/validators/taskValidator.ts (150 lines)
- Validation logic
- Shared across endpoints
- Comprehensive
```

## Refactoring Principles

The workflow enforces:

1. **Characterization tests first** - Capture current behavior
2. **Small steps** - Refactor incrementally
3. **Continuous verification** - Test after each change
4. **Behavior preservation** - No functional changes
5. **Evidence** - Document what changed and why

## Common Refactoring Patterns

### Extract Function
```typescript
// Before
function createTask(data) {
  // 50 lines of validation
  // 30 lines of database logic
  // 20 lines of response formatting
}

// After
function createTask(data) {
  validateTask(data);        // extracted
  const task = saveTask(data); // extracted
  return formatResponse(task); // extracted
}
```

### Extract Class
```typescript
// Before
class TaskController {
  // validation + business + HTTP mixed
}

// After
class TaskValidator { /* validation */ }
class TaskService { /* business logic */ }
class TaskController { /* HTTP only */ }
```

### Rename for Clarity
```typescript
// Before
const x = getData();

// After
const userProfile = fetchUserProfile();
```

## Timeline

- Characterization tests: 30-60 minutes
- Extraction refactoring: 1-2 hours
- Verification: 15 minutes
- Documentation: 15 minutes
- **Total**: 2-4 hours for major refactoring

## Tips

1. **Don't mix refactoring and features** - Separate concerns
2. **Commit after each step** - Easy rollback if needed
3. **Watch characterization tests** - They catch behavior changes
4. **Keep refactorings small** - Easier to verify
5. **Update documentation** - Architecture changed
6. **Consider API contracts** - Don't break public APIs

## When to Use Refactor Workflow

✅ **Good candidates**:
- Extracting duplicated code
- Improving naming
- Splitting large modules
- Simplifying conditionals

❌ **Not for**:
- Adding features
- Fixing bugs
- Changing behavior
- Major rewrites

## Comparison: With vs Without HyperFlow

**Without HyperFlow**:
- Refactor directly
- Hope nothing breaks
- Maybe run tests
- Hope for the best

**With HyperFlow**:
- Capture behavior with tests
- Refactor with confidence
- Verify continuously
- Know behavior is preserved

## See Also

- [Greenfield Workflow](greenfield-workflow.md) - Start new project
- [Bugfix Workflow](bugfix-workflow.md) - Fix production bugs
