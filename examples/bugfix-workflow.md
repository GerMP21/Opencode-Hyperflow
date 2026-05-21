# Example: Bugfix Workflow with OpenCode

Complete walkthrough of fixing a production bug using HyperFlow's bugfix workflow.

## Scenario

A critical bug is reported in production: "Users can delete other users' tasks." You need to fix this safely with proper regression testing.

## Prerequisites

- OpenCode with HyperFlow plugin
- Existing HyperFlow project
- Bug report with reproduction steps

## The Bug

**Report**:
```
Severity: Critical
Title: Authorization bypass in task deletion

Steps to reproduce:
1. Login as User A
2. Create a task (Task #1)
3. Login as User B
4. Send DELETE /tasks/1
5. Task is deleted (should be 403 Forbidden)

Expected: 403 Forbidden
Actual: 200 OK, task deleted
```

## Step-by-Step Bugfix Workflow

### Step 1: Check Current Status

```
/hf-status
```

**Output**:
```
Phase: HANDOFF_READY
Active Plan: PLAN-0001 (completed)
Current Task: None

Next Action: Start bugfix workflow
```

### Step 2: Start Bugfix Workflow

```
/hf-bugfix
```

**Agent (@hyper-conductor)** guides you through:

1. **Identify the bug** - Authorization check missing in DELETE endpoint
2. **Write regression test** - Test that verifies the bug exists
3. **Confirm test fails** - Test catches the bug
4. **Fix the bug** - Add authorization check
5. **Verify test passes** - Bug is fixed
6. **Run full test suite** - No regressions

**Expected Output**:
```
✓ Bug identified: Missing authorization in DELETE /tasks/:id
✓ Regression test written: tests/authz.test.ts
✓ Test fails as expected (catches bug)
✓ Fix implemented: Added ownership check
✓ Test passes
✓ Full test suite: All passing
✓ No regressions detected
```

### Step 3: Verify Fix

Run quality gates to ensure nothing broke:

```
/hf-verify
```

**Expected**:
```
✓ All quality gates passed
✓ Security audit: passed
✓ Authorization tests: passing
```

### Step 4: Review and Ship

```
/hf-review
/hf-ship
```

## What Happens Under the Hood

The `/hf-bugfix` command:

1. **Loads context** - Current codebase state
2. **Creates failing test**:
   ```typescript
   test('users cannot delete other users tasks', async () => {
     const userA = await createUser('user-a');
     const userB = await createUser('user-b');
     const task = await createTask(userA.id, 'Test task');
     
     const response = await request(app)
       .delete(`/tasks/${task.id}`)
       .set('Authorization', `Bearer ${userB.token}`);
     
     expect(response.status).toBe(403);
     expect(await getTask(task.id)).not.toBeNull();
   });
   ```

3. **Confirms test fails** - Verifies test catches the bug
4. **Implements minimal fix**:
   ```typescript
   app.delete('/tasks/:id', async (req, res) => {
     const task = await getTask(req.params.id);
     if (task.userId !== req.user.id) {
       return res.status(403).json({ error: 'Forbidden' });
     }
     await deleteTask(req.params.id);
     res.json({ success: true });
   });
   ```

5. **Verifies test passes** - Bug is fixed
6. **Runs full test suite** - No regressions

## Safety Principles

The bugfix workflow enforces:

1. **Regression test first** - Prevents reintroduction
2. **Minimal changes** - Reduces risk
3. **Full test verification** - Catches side effects
4. **Evidence logging** - Audit trail

## Timeline

- Bug identification: 5 minutes
- Test writing: 10 minutes
- Fix implementation: 15 minutes
- Verification: 5 minutes
- **Total**: ~35 minutes for critical bug

## Tips

1. **Never skip regression test** - It's your safety net
2. **Keep fix minimal** - Don't refactor while fixing
3. **Test edge cases** - What about admins? shared tasks?
4. **Document in decisions** - Add DEC-XXXX explaining the fix
5. **Update security audit** - Run `/hf-verify` before shipping

## Comparison: With vs Without HyperFlow

**Without HyperFlow**:
- Fix bug directly
- Hope you don't break anything
- Maybe write test later
- Deploy and pray

**With HyperFlow**:
- Write regression test first
- Verify it catches the bug
- Fix with confidence
- Verify no regressions
- Deploy with evidence

## See Also

- [Greenfield Workflow](greenfield-workflow.md) - Start new project
- [Refactor Workflow](refactor-workflow.md) - Safe refactoring
