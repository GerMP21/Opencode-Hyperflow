# Troubleshooting Guide

This guide covers common problems encountered when installing or using HyperFlow, with accurate solutions. For context on how HyperFlow commands work, see [Architecture](architecture.md).

## Terminology Recap

| Term | What it is |
|------|-----------|
| `npx opencode-hyperflow install` | CLI command — installs HyperFlow files into your project |
| `npx opencode-hyperflow doctor` | CLI command — checks installation health |
| `/hf-init`, `/hf-plan`, etc. | Slash commands — typed inside OpenCode's chat interface |
| `@hyper-conductor` | Agent — invoked by typing `@agent-name` in OpenCode |

The CLI (`npx opencode-hyperflow`) handles **installation only**. All workflow operations (`/hf-*`) run **inside OpenCode**.

---

## Installation Issues

### "HyperFlow not installed" — assets missing from `.opencode/`

**Symptom**: OpenCode doesn't recognize `/hf-*` commands, or `doctor` reports missing assets.

**Cause**: HyperFlow was not installed, or was installed to the wrong directory.

**Solution**:
```bash
# Install into the current project directory
npx opencode-hyperflow install

# Verify installation
npx opencode-hyperflow doctor
```

---

### Conflicts detected during install

**Symptom**:
```
[!] Conflict at .opencode/agents/hyper-conductor.md: user-file
    (use --force to overwrite)
```

**Cause**: A file in `.opencode/` was manually modified after a previous install. HyperFlow detects the modification and refuses to overwrite silently.

**Solution**:
```bash
# Preview what would change without writing anything
npx opencode-hyperflow install --dry-run

# Force overwrite — creates a timestamped backup of each conflicting file first
npx opencode-hyperflow install --force
```

Backups are created alongside the overwritten file with names like `agents-hyper-conductor.md.backup.20240115-103000`. You can retrieve your changes from them.

---

### Wrong number of agents/commands/skills in doctor output

**Symptom**:
```
[x] Required HyperFlow OpenCode assets are missing
```

**Cause**: Partial installation, or assets were deleted.

**Solution**:
```bash
# Re-run the installer — it skips files that are already identical
npx opencode-hyperflow install

# Check specific asset counts
npx opencode-hyperflow doctor
# Should report: 11 agents, 21 commands, 16 skills, 37 tools, 7 plugins
```

---

### OpenCode doesn't show `/hf-*` commands

**Symptom**: Typing `/hf` in OpenCode shows no suggestions.

**Cause**: HyperFlow is installed but OpenCode hasn't loaded the commands, or installation is in the wrong directory.

**Checklist**:
1. Make sure `.opencode/commands/hf-init.md` exists in your **project root** (not a subdirectory).
2. Make sure `opencode.json` in your project root contains `"plugin": ["opencode-hyperflow"]`.
3. Restart OpenCode after installation.

```bash
ls .opencode/commands/ | head -5    # Should show hf-*.md files
cat opencode.json                    # Should show "plugin": ["opencode-hyperflow"]
```

---

### Doctor reports partial install or running recovery record

**Symptom**:
```
[x] HyperFlow installation appears incomplete
[x] Install recovery record is still running
```

**Cause**: A previous `install` run was interrupted.

**Solution**: Simply re-run the installer. It detects and automatically rolls back the incomplete installation before retrying:

```bash
npx opencode-hyperflow install
```

---

## Workflow Issues (Inside OpenCode)

All issues below happen when running `/hf-*` commands inside OpenCode.

---

### "HyperFlow is not initialized"

**Symptom**:
```
Error: HyperFlow state not found. Run /hf-init first.
```

**Cause**: The `.hyperflow/state.json` file does not exist.

**Solution**: Run `/hf-init` inside OpenCode to create the `.hyperflow/` directory structure and initialize state.

---

### "Blocked by unresolved questions"

**Symptom**:
```
Error: Planning blocked by unresolved questions:
  - Q-0001: Which database should we use?
Run /hf-clarify to answer questions.
```

**Cause**: Open questions in `.hyperflow/questions/` are marked as blocking planning.

**Solution**:
```
# Inside OpenCode:
/hf-clarify
```

The `@spec-architect` agent will guide you through answering each blocking question. Answers are recorded as decisions in `.hyperflow/decisions/`.

Alternatively, read the question file directly and answer it:
```bash
cat .hyperflow/questions/Q-0001.md
```

---

### "Illegal phase transition"

**Symptom**:
```
Error: Illegal phase transition: IMPLEMENTING → SPEC_DRAFTED
Current phase: IMPLEMENTING
```

**Cause**: The requested operation is not valid in the current workflow phase.

**Solution**: Run `/hf-status` inside OpenCode to see the current phase and the recommended next action. Follow the recommended command.

```
# Inside OpenCode:
/hf-status
```

The `@hyper-conductor` will tell you exactly what you should run next.

---

### Stack shows as unknown after `/hf-init`

**Symptom**:
```
⚠ Stack unknown — run /hf-clarify
```

**Cause**: HyperFlow could not detect the project's technology stack from the files in the directory. This is normal for empty or greenfield projects.

**Solution**:
```
# Inside OpenCode:
/hf-clarify
```

The `@spec-architect` will ask about your language, framework, runtime, package manager, database, and deployment target. Answers are saved as atomic decision files.

---

### Tests fail after implementation — repair cap reached

**Symptom**:
```
Warning: Repair cap reached for TASK-0001 (3/3 attempts)
Task status: blocked
See .hyperflow/verification/ for logs
```

**Cause**: The Build Engineer attempted to fix failing tests three times and could not resolve them.

**Diagnosis**:
```bash
# View compressed failure summary
cat .hyperflow/verification/TASK-0001-failure-summary.json

# View raw test output
ls .hyperflow/verification/
cat .hyperflow/verification/unit.log
```

**Solution options**:
1. Manually read the failing test and fix the implementation yourself, then run `/hf-implement TASK-0001` again inside OpenCode.
2. Run `/hf-replan` with feedback to break the task into smaller steps.
3. Run `/hf-clarify` if the failure indicates a spec ambiguity.

---

### Plan was rejected or needs to be regenerated

**Symptom**: You ran `/hf-plan` and the generated plan does not match your technical preferences.

**Solution**:
```
# Inside OpenCode — provide specific feedback:
/hf-replan Prefer FastAPI instead of Node.js, use PostgreSQL not SQLite

# Or with updated requirements:
/hf-replan Add a caching layer requirement from our architecture decision
```

Previous plan versions are preserved in `.hyperflow/plans/`. Replanning creates a new version (PLAN-0002, PLAN-0003, etc.).

---

### "Path outside project root" when loading PRD

**Symptom**:
```
Error: PRD path outside project root: ../external/prd.md
Policy: PRD paths must be within project
```

**Cause**: HyperFlow enforces that PRD files must be inside the project directory to prevent accidental access to files outside the repo.

**Solution**:
```bash
# Copy the PRD into your project first
cp /path/to/external/prd.md ./docs/prd.md

# Then load it inside OpenCode:
# /hf-load-prd docs/prd.md
```

---

### Quality gate "setup-required"

**Symptom**:
```
⚠ Quality gate 'coverage' status: setup-required
   Missing dependencies: @vitest/coverage-v8
```

**Cause**: The test framework has been selected but the required npm/pip/etc. packages are not installed.

**Solution**:
```bash
# Install the missing dependency (npm example)
npm install --save-dev @vitest/coverage-v8

# Then re-run the test map inside OpenCode:
# /hf-testmap
```

HyperFlow will ask for your approval before auto-installing dependencies.

---

## State and File Issues

### Corrupt state.json

**Symptom**: Doctor reports state as invalid, or commands fail with schema errors.

**Diagnosis**:
```bash
# Check if state.json is valid JSON
cat .hyperflow/state.json | python3 -m json.tool

# Run doctor in JSON mode for full details
npx opencode-hyperflow doctor --json
```

**Solution**:
```bash
# Option 1: Re-install to get a fresh state (only if workflow hasn't started)
npx opencode-hyperflow install

# Option 2: Manually edit state.json to fix the invalid field
# See docs/schemas.md for the expected schema

# Option 3: Reset inside OpenCode (you will lose workflow progress)
# /hf-reset full
```

---

### Stale lock file

**Symptom**:
```
Error: State is locked by another process
Lock file: .hyperflow/.state.lock
```

**Cause**: A previous process crashed without releasing the lock.

**Solution**:
```bash
# Check if the process is still running
# (The PID may be in the lock file)
cat .hyperflow/.state.lock

# If the process is gone, remove the stale lock
rm .hyperflow/.state.lock

# Verify state is intact
npx opencode-hyperflow doctor
```

---

### `.hyperflow/` directories are missing after install

**Symptom**: Doctor reports required directories as missing.

**Cause**: The installer creates directories only if they don't exist. If they were deleted manually, they won't be recreated by a subsequent install (which sees all files as identical).

**Solution**:
```bash
# Create the directories manually
mkdir -p .hyperflow/prd .hyperflow/specs .hyperflow/questions \
         .hyperflow/decisions .hyperflow/plans .hyperflow/verification

# Or re-run install which will also re-initialize state
npx opencode-hyperflow install
```

---

## Recovery Procedures

### Start over completely

```bash
# 1. Back up your current workflow state if you want to keep it
cp -r .hyperflow .hyperflow-backup-$(date +%Y%m%d-%H%M%S)

# 2. Remove HyperFlow artifacts
rm -rf .hyperflow

# 3. Optionally remove and re-install OpenCode assets
#    (only if assets are corrupted)
npx opencode-hyperflow install --force

# 4. Re-initialize inside OpenCode
# /hf-init
```

---

### Restore from git

If you commit `.hyperflow/` to git (recommended), you can restore any previous state:

```bash
# View history of state changes
git log --oneline -- .hyperflow/state.json

# Restore to a specific commit
git checkout abc1234 -- .hyperflow/

# Verify restored state
npx opencode-hyperflow doctor
```

---

### Re-install without losing workflow state

If you want to upgrade HyperFlow assets but keep your `.hyperflow/` workflow data:

```bash
# Re-install assets only — .hyperflow/ is never touched by the installer
npx opencode-hyperflow install
# If there are conflicts with modified managed files:
npx opencode-hyperflow install --force
```

The installer touches only `.opencode/` (agents, commands, skills, tools, plugins). Your `.hyperflow/` directory (state, specs, plans, decisions, etc.) is never modified by the installer.

---

## Doctor Command Reference

```bash
# Standard health check
npx opencode-hyperflow doctor

# Machine-readable JSON output (for scripting)
npx opencode-hyperflow doctor --json

# Check a specific project directory
npx opencode-hyperflow doctor --target /path/to/project

# Global install check
npx opencode-hyperflow doctor --global
```

### What Doctor Checks

| Check Code | Description | Severity |
|------------|-------------|----------|
| `REPO_ROOT_DETECTED` | Repository root found | Pass |
| `GIT_REPOSITORY` | Git repo initialized | Warning if missing |
| `OPENCODE_CONFIG_FOUND` | `.opencode/` or `opencode.json` exists | Warning if missing |
| `HYPERFLOW_DIRECTORY_PRESENT` | `.hyperflow/` subdirs exist | Fail if missing |
| `REQUIRED_ASSETS_PRESENT` | All required assets installed | Fail if missing |
| `OPTIONAL_ASSETS_MISSING` | Optional assets (skills, tools, plugins) | Warning if missing |
| `STATE_SCHEMA_VALID` | `state.json` passes Zod schema | Fail if invalid |
| `STACK_STATUS_UNKNOWN` | Stack not yet configured | Warning |
| `TEST_MAP_MISSING` | No test map configured | Warning |
| `PARTIAL_INSTALL_DETECTED` | Install did not complete | Fail |

### Sample Healthy Output

```
OpenCode HyperFlow Install
==============================

[1/5] Copying agents, commands, skills, tools to .opencode/ ...
[ok] Assets installed: 93 new, 0 updated → /my-project/.opencode

[2/5] Creating .hyperflow/ artifact directories ...
[ok] Created 7 .hyperflow/ subdirectories

[3/5] Registering opencode-hyperflow plugin in OpenCode config ...
[ok] Plugin registered → /my-project/opencode.json

[4/5] Verifying installation ...
[ok] Installation verified (3 warnings)

★  HyperFlow installed!

Next steps:
  1. Start OpenCode: $ opencode
  2. Initialize HyperFlow: > /hf-init
  3. Load a PRD or write specs:
     > /hf-load-prd docs/product.md
     > /hf-spec Build a multi-tenant dashboard
```

---

## Error Code Reference

| Code | Meaning | Typical Cause | Action |
|------|---------|--------------|--------|
| `E_PHASE` | Illegal phase transition | Wrong command for current phase | Run `/hf-status` for guidance |
| `E_BLOCK` | Blocked by unresolved question | Unanswered question in `.hyperflow/questions/` | Run `/hf-clarify` |
| `E_APPROVE` | Approval required | Destructive operation without consent | Review and confirm inside OpenCode |
| `E_CONFLICT` | File conflict on install | User-modified managed file | Run `npx opencode-hyperflow install --force` |
| `E_VALIDATION` | Schema validation failed | Corrupt or manually broken JSON | Fix JSON or restore from backup |
| `E_LOCK` | Resource locked | Stale lock file | Remove `.hyperflow/.state.lock` |
| `E_NOT_FOUND` | File not found | Missing artifact or wrong path | Check paths, re-run preceding command |
| `E_PERMISSION` | Permission denied | File system permission issue | Check file/dir permissions |

---

## Getting Help

When reporting issues, include the following:

```bash
# Installation health
npx opencode-hyperflow doctor --json

# State file
cat .hyperflow/state.json

# Asset counts
ls .opencode/agents/ | wc -l
ls .opencode/commands/ | wc -l
ls .opencode/tools/ | wc -l

# Any verification logs
ls .hyperflow/verification/
```

Report issues at: https://github.com/anomalyco/opencode-hyperflow/issues
