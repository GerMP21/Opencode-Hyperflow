<!-- hyperflow-managed version=1 -->
---
name: tdd-workflow
description: Test-Driven Development red-green-refactor cycle guidelines
---

## TDD Red-Green-Refactor Cycle

### Phase 1: RED - Write a Failing Test

1. **Understand the requirement**: Read the acceptance criteria carefully
2. **Write the test first**: Before any production code
3. **Make it fail**: Run the test and confirm it fails with a clear error
4. **Verify the failure**: The error message should explain what's missing

**Test characteristics**:
- One concept per test
- Descriptive name explaining behavior
- Clear assertion with helpful failure message
- Fast execution (< 100ms ideally)

### Phase 2: GREEN - Make It Pass

1. **Write minimal code**: Just enough to make the test pass
2. **No refactoring yet**: Focus only on passing
3. **Run the test**: Confirm it passes
4. **If failing, fix**: Debug until green

**Guidelines**:
- Don't worry about elegance yet
- Hardcode if needed (temporary)
- Copy-paste acceptable (will refactor)
- Speed over cleanliness

### Phase 3: REFACTOR - Improve Quality

1. **Clean up**: Remove duplication, improve names
2. **Run tests frequently**: After every change
3. **Keep tests green**: Never refactor with failing tests
4. **Commit when done**: Green state with clean code

**Refactoring targets**:
- Duplicate code → Extract function/class
- Unclear names → Rename for intent
- Long functions → Extract smaller functions
- Complex conditionals → Simplify or extract
- Comments explaining code → Make code self-documenting

## TDD Rules

1. **No production code without failing test**: Ever
2. **Tests should be independent**: No shared state
3. **Tests should be fast**: Run them frequently
4. **One assert per test concept**: Multiple asserts OK if related
5. **Test behavior, not implementation**: Refactor-safe tests

## When Stuck

- **Test too complex?** Break into smaller tests
- **Can't write test?** Requirement unclear, ask for clarification
- **Can't make pass?** Test may be testing wrong thing
- **Refactoring breaks tests?** Tests too coupled to implementation

## Signs of Good TDD

- Confidence to change code
- Fast feedback loop
- Tests document behavior
- Refactoring is safe
- Bugs caught immediately
