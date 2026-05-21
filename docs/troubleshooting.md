# Troubleshooting Guide

Common issues and solutions for HyperFlow.

## Doctor Command

The `doctor` command diagnoses HyperFlow installation and state issues.

### Basic Usage

```bash
# Human-readable output
opencode-hyperflow doctor

# JSON output for scripting
opencode-hyperflow doctor --json

# Specific target directory
opencode-hyperflow doctor --target ./my-project
```

### Doctor Checks

| Check | Description | Severity |
|-------|-------------|----------|
| OpenCode Config | `.opencode/` exists and is valid | Warning |
| Asset Counts | Agents, commands, skills, tools, plugins | Error |
| State File | `.hyperflow/state.json` exists and valid | Error |
| Schema Version | State schema version supported | Error |
| Phase Validity | Current phase is valid | Error |
| Stack Detection | Stack detected or question exists | Warning |
| Git Repository | Git repo initialized | Info |
| Quality Gates | Gates configured | Warning |
| Pending Migrations | Schema migrations available | Warning |

### Sample Output

```bash
$ opencode-hyperflow doctor

HyperFlow Doctor
================

✓ OpenCode configuration found
  └─ 16 agents, 21 commands, 34 skills, 36 tools, 6 plugins

✓ State file valid
  └─ Schema version: 1
  └─ Phase: PLAN_CONFIRMED

✓ Git repository detected

✓ Stack detected
  └─ TypeScript, Node.js, Vitest

⚠ Pending migrations
  └─ Migration MIG-0001 available (v1 → v2)
  └─ Run: opencode-hyperflow doctor --migrate

─────────────────────────
Status: Healthy (1 warning)
```

## Common Issues

### Issue: "HyperFlow is not initialized"

**Error**:
```
Error: HyperFlow is not initialized: run hf-init before hf-implement.
```

**Cause**: Commands run before `hf-init`

**Solution**:
```bash
# Initialize HyperFlow
opencode-hyperflow init

# Verify initialization
opencode-hyperflow status
```

### Issue: "Conflicts detected during install"

**Error**:
```
Error: Conflicts detected:
  - .opencode/commands/hf-init.md
  - .opencode/agents/hyper-conductor.md
Use --dry-run to preview or --force to overwrite with backup.
```

**Cause**: Existing OpenCode files differ from templates

**Solution**:
```bash
# Preview changes without overwriting
opencode-hyperflow init --dry-run

# Force overwrite with backup
opencode-hyperflow init --force

# Or manually resolve conflicts
# (Compare files and merge changes)
```

### Issue: "Blocked by unresolved questions"

**Error**:
```
Error: Planning blocked by unresolved questions:
  - Q-0001: Which database should we use?
Run hf-clarify to answer questions.
```

**Cause**: Questions marked as blocking planning

**Solution**:
```bash
# Interactive mode
opencode-hyperflow clarify --interactive

# Or with answer file
echo '{"Q-0001": "PostgreSQL"}' > answers.json
opencode-hyperflow clarify --answer-file answers.json

# Verify resolution
opencode-hyperflow status
```

### Issue: "Illegal phase transition"

**Error**:
```
Error: Illegal phase transition: IMPLEMENTED → SPEC_DRAFTED
Current phase: IMPLEMENTED
Allowed next phases: VERIFYING, BLOCKED
```

**Cause**: Attempting invalid workflow state change

**Solution**:
```bash
# Check current status
opencode-hyperflow status

# Follow recommended next action
# Or reset if needed
opencode-hyperflow reset soft
```

### Issue: Tests fail after implementation

**Error**:
```
Error: Task TASK-0001 blocked after 3 repair attempts
See .hyperflow/verification/TASK-0001-implementation.json
```

**Cause**: Implementation doesn't satisfy tests

**Solution**:
```bash
# View failure details
cat .hyperflow/verification/TASK-0001-implementation.json

# View test output
cat .hyperflow/verification/TASK-0001-test.log

# Manual fix
code src/auth/service.ts  # Edit implementation

# Re-run implementation
opencode-hyperflow implement TASK-0001

# Or skip (mark as passed)
opencode-hyperflow implement TASK-0001 --skip-tests  # Not recommended
```

### Issue: "Schema validation failed"

**Error**:
```
Error: Schema validation failed for .hyperflow/state.json
Field: phase
Expected: valid WorkflowPhase
Received: "INVALID_PHASE"
```

**Cause**: State file corrupted or manually edited incorrectly

**Solution**:
```bash
# Validate specific file
opencode-hyperflow doctor --validate .hyperflow/state.json

# Restore from backup
ls -la .hyperflow/backups/
cp .hyperflow/backups/2024-01-15-10-00-00/state.json .hyperflow/

# Or reset everything
opencode-hyperflow reset full --approve
opencode-hyperflow init
```

### Issue: "Repair cap reached"

**Error**:
```
Warning: Repair cap reached for TASK-0001
Attempts: 3/3
Task status: blocked
```

**Cause**: Implementation failed 3 times

**Solution**:
```bash
# View detailed failure log
cat .hyperflow/verification/TASK-0001-failure-summary.json

# Manual investigation
# 1. Read task: cat .hyperflow/tasks.json | jq '.tasks[] | select(.id == "TASK-0001")'
# 2. Check spec: cat .hyperflow/specs/SPEC-0001.md
# 3. Review code: code src/

# After manual fix, mark unblocked
# (Edit tasks.json status to "pending" or replan)
opencode-hyperflow replan --reason "Fixed implementation approach"
```

### Issue: "Approval required"

**Error**:
```
Error: Approval required for operation
Kind: delete-files
Reason: Attempting to delete 3 existing files
Use --approve to confirm.
```

**Cause**: Destructive operation without approval

**Solution**:
```bash
# Review what will be deleted
opencode-hyperflow reset full --dry-run

# Approve if acceptable
opencode-hyperflow reset full --approve
```

### Issue: "Command not found"

**Error**:
```
Error: Unknown command: hf-implementt
Did you mean: hf-implement?
```

**Cause**: Typo in command name

**Solution**:
```bash
# List available commands
opencode-hyperflow --help

# Correct command
opencode-hyperflow implement TASK-0001
```

### Issue: Stack detection failed

**Warning**:
```
Warning: Stack detection returned STACK_UNKNOWN
Created question: Q-0001
```

**Cause**: Project structure not recognized

**Solution**:
```bash
# Answer the stack question
opencode-hyperflow clarify --interactive

# Or manually create test-map.json
# (See docs/schemas.md for format)
```

### Issue: "Lock file exists"

**Error**:
```
Error: State is locked by another process
Lock file: .hyperflow/.state.lock
PID: 12345
```

**Cause**: Concurrent access or stale lock

**Solution**:
```bash
# Check if process exists
ps aux | grep 12345

# If process doesn't exist, remove stale lock
rm .hyperflow/.state.lock

# If process exists, wait for completion
# Or kill if stuck: kill 12345
```

### Issue: Quality gate setup required

**Warning**:
```
Warning: Quality gate 'coverage' status: setup-required
Missing dependencies: c8, @vitest/coverage-v8
```

**Cause**: Test dependencies not installed

**Solution**:
```bash
# Install missing dependencies (manual)
npm install --save-dev c8 @vitest/coverage-v8

# Update test-map
opencode-hyperflow testmap

# Verify
cat .hyperflow/test-map.json
```

### Issue: "Path outside project root"

**Error**:
```
Error: Path outside project root: ../outside.md
Policy: PRD paths must be within project
```

**Cause**: Attempting to load PRD from outside project

**Solution**:
```bash
# Copy PRD into project
cp /path/to/prd.md ./docs/prd.md

# Load from project path
opencode-hyperflow load-prd docs/prd.md
```

## Diagnostic Commands

### Check State

```bash
# View raw state
cat .hyperflow/state.json | jq

# Pretty print
opencode-hyperflow status --json | jq
```

### Verify Artifacts

```bash
# List all artifacts
ls -la .hyperflow/

# Verify spec count
ls .hyperflow/specs/ | wc -l

# Check task graph
cat .hyperflow/tasks.json | jq '.tasks | length'
```

### Debug Commands

```bash
# Verbose output
DEBUG=hyperflow opencode-hyperflow status

# Trace command execution
DEBUG=hyperflow:* opencode-hyperflow implement TASK-0001

# Show full error stack
opencode-hyperflow implement TASK-0001 --verbose
```

## Recovery Procedures

### Complete Reset

Nuclear option: start over completely

```bash
# 1. Backup current state
cp -r .hyperflow .hyperflow-backup-$(date +%Y%m%d)

# 2. Remove HyperFlow
rm -rf .hyperflow .opencode

# 3. Re-initialize
opencode-hyperflow init

# 4. Re-import PRD
opencode-hyperflow load-prd docs/prd.md
```

### Restore From Backup

```bash
# List backups
ls -lt .hyperflow/backups/

# Restore specific backup
cp -r .hyperflow/backups/2024-01-15-10-00-00/* .hyperflow/

# Verify
opencode-hyperflow doctor
opencode-hyperflow status
```

### Git Recovery

If using git, restore from git history:

```bash
# Check git status
git status

# Restore .hyperflow from last commit
git checkout HEAD -- .hyperflow/

# Or restore from specific commit
git checkout abc123 -- .hyperflow/

# Verify
opencode-hyperflow doctor
```

## Getting Help

### Logs and Evidence

When reporting issues, include:

```bash
# State file
cat .hyperflow/state.json

# Doctor output
opencode-hyperflow doctor --json

# Recent audit logs
tail -n 50 .hyperflow/audit.log

# Verification logs
ls .hyperflow/verification/
```

### Debug Mode

Enable debug logging:

```bash
# Set environment variable
export DEBUG=hyperflow

# Run command
opencode-hyperflow implement TASK-0001
```

### Version Information

```bash
# CLI version
opencode-hyperflow --version

# Schema version
cat .hyperflow/state.json | jq '.version'

# Node version
node --version

# Package info
npm list opencode-hyperflow
```

## Preventing Issues

### Best Practices

1. **Commit regularly**
   ```bash
   git add .hyperflow/
   git commit -m "HyperFlow checkpoint: phase VERIFIED"
   ```

2. **Use dry-run**
   ```bash
   opencode-hyperflow init --dry-run
   opencode-hyperflow ship --dry-run
   ```

3. **Check status before major ops**
   ```bash
   opencode-hyperflow status
   opencode-hyperflow doctor
   ```

4. **Answer questions promptly**
   ```bash
   # Don't let questions block workflow
   opencode-hyperflow clarify --interactive
   ```

5. **Review plans before activation**
   ```bash
   cat .hyperflow/plans/PLAN-0001.md
   # Review before continuing
   ```

### Health Check Script

Add to package.json:

```json
{
  "scripts": {
    "hyperflow:check": "opencode-hyperflow doctor && opencode-hyperflow status"
  }
}
```

Then run:

```bash
npm run hyperflow:check
```

## Error Code Reference

| Code | Meaning | Action |
|------|---------|--------|
| `E_PHASE` | Illegal phase transition | Check status |
| `E_BLOCK` | Blocked by dependencies | Resolve blockers |
| `E_APPROVE` | Approval required | Review and approve |
| `E_CONFLICT` | File conflict | Use --force or resolve |
| `E_VALIDATION` | Schema invalid | Fix or restore backup |
| `E_LOCK` | Resource locked | Clear stale locks |
| `E_NOT_FOUND` | File not found | Check paths |
| `E_PERMISSION` | Permission denied | Check file permissions |
| `E_TIMEOUT` | Operation timed out | Retry |
| `E_UNKNOWN` | Unexpected error | Report with logs |
