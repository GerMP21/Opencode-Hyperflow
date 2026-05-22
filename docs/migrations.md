# Migration and Rollback Guide

Guide for managing schema migrations, version upgrades, and rollbacks.

## Schema Versioning

### Current Version

**Schema Version**: 1 (current as of `opencode-hyperflow` v0.1.0)

The schema version is stored in:
- `state.json`: `version` field
- `tasks.json`: `version` field
- `test-map.json`: `version` field
- `quality-gates.json`: `version` field

### Version History

| Version | Introduced In | Changes |
|---------|--------------|---------|
| 1 | 0.1.0 | Initial schema — all core artifacts |

## Migration Policy

### Migration Principles

1. **Backward Compatibility**: Minor versions are backward compatible
2. **Auto-migration**: Minor changes auto-migrate with backup
3. **Approval Gates**: Major changes require explicit approval
4. **Rollback Support**: All migrations create backups
5. **Validation**: All artifacts validated before and after migration

### Migration Types

| Type | Description | Behavior |
|------|-------------|----------|
| **Patch** | Bug fixes in validation | Silent auto-migrate |
| **Minor** | Additive changes | Auto-migrate with backup |
| **Major** | Breaking changes | Requires approval |

## Migration Process

### Automatic Migration

Minor migrations happen automatically:

```
1. Detect version mismatch
2. Create backup of all artifacts
3. Apply migration transforms
4. Validate new schema
5. Update version marker
6. Log migration record
```

### Migration Record

Each migration is recorded in state:

```typescript
interface MigrationRecord {
  id: "MIG-0001";
  fromVersion: 1;
  toVersion: 2;
  name: "add-priority-field-to-tasks";
  appliedAt: "2024-01-15T10:00:00Z";
  status: "applied" | "failed" | "recovered";
  diagnostics: ["Backup created at .hyperflow/backups/..."];
}
```

### Manual Migration Trigger

Force migration check:

```bash
opencode-hyperflow doctor --migrate
```

## Migration Scenarios

### Scenario 1: Minor Schema Update

Adding a new optional field:

```typescript
// Old schema
interface Task {
  id: string;
  title: string;
  // ...
}

// New schema - additive change
interface Task {
  id: string;
  title: string;
  priority?: "low" | "medium" | "high";  // New optional field
  // ...
}
```

**Migration Behavior**:
- Auto-migrates with backup
- Existing tasks get default value or undefined
- No approval required

### Scenario 2: Major Schema Update

Changing required field types:

```typescript
// Old schema
interface State {
  phase: string;
  // ...
}

// New schema - breaking change
interface State {
  phase: WorkflowPhaseEnum;  // Changed from string to enum
  subPhase: string;          // New required field
  // ...
}
```

**Migration Behavior**:
- Requires `--approve` flag
- Creates full backup
- Transforms existing data
- Validates all artifacts

### Scenario 3: Artifact Restructuring

Moving from single file to directory:

```
Old structure:
.hyperflow/
  tasks.json

New structure:
.hyperflow/
  tasks/
    index.json
    TASK-0001.json
    TASK-0002.json
```

**Migration Behavior**:
- Major migration (requires approval)
- Preserves all data
- Creates backup before split

## Rollback Procedures

### Automatic Rollback

If migration fails:

1. Detect failure
2. Restore from backup
3. Mark migration as "recovered"
4. Log diagnostic information
5. Return error to user

### Manual Rollback

To manually rollback to a previous version:

```bash
# 1. List available backups
ls -la .hyperflow/backups/

# 2. Restore specific backup
cp -r .hyperflow/backups/2024-01-15-10-00-00/* .hyperflow/

# 3. Verify restoration
opencode-hyperflow doctor

# 4. Update state version if needed
# (Edit state.json version field to match restored data)
```

### Selective Rollback

Rollback specific artifacts:

```bash
# Restore only state.json
cp .hyperflow/backups/2024-01-15-10-00-00/state.json .hyperflow/

# Restore only a specific spec
cp .hyperflow/backups/2024-01-15-10-00-00/specs/SPEC-0001.md .hyperflow/specs/
```

## Version Compatibility

### CLI Version vs Schema Version

| CLI Version | Supported Schema Versions |
|-------------|---------------------------|
| 0.0.1-alpha.1 | 1 |
| 0.1.x | 1, 2 |
| 0.2.x | 1, 2, 3 |

### Forward Compatibility

Older CLIs cannot read newer schemas:

```bash
# Schema version 2, CLI version 0.0.1-alpha.1
/hf-status (inside OpenCode)
# Error: Schema version 2 not supported. Please upgrade CLI.
```

### Backward Compatibility

Newer CLIs can read older schemas:

```bash
# Schema version 1, CLI version 0.1.x
/hf-status (inside OpenCode)
# OK: Auto-migrates schema 1 to 2
```

## Upgrade Procedures

### Upgrading HyperFlow

```bash
# Re-run the installer to upgrade to the latest version
npx opencode-hyperflow@latest install

# The installer detects managed files (hyperflow-managed version=N markers)
# and updates them when the managed version is newer.
# User-modified files are refused unless --force is passed.

# Verify the upgrade
npx opencode-hyperflow doctor
```

### Post-Upgrade Validation

After upgrading:

```bash
# 1. Check installation health
npx opencode-hyperflow doctor

# 2. Run inside OpenCode to check state
/hf-status

# 3. If artifacts have schema issues, run doctor in JSON mode
npx opencode-hyperflow doctor --json
```

## Cross-Version Workflows

### Working with Multiple Projects

Different projects may use different schema versions:

```bash
# Project A uses schema v1
cd project-a
/hf-status (inside OpenCode)  # Uses schema v1

# Project B uses schema v2
cd ../project-b
/hf-status (inside OpenCode)  # Auto-migrates to v2
```

### Locking Schema Version

Prevent automatic migrations:

```json
// .hyperflow/state.json
{
  "version": 1,
  "migrationPolicy": "manual",
  // ...
}
```

With manual policy:
- Doctor reports available migrations
- Auto-migration is disabled
- Explicit `--migrate` required

## Backup Strategy

### Backup Locations

Backups are stored in:

```
.hyperflow/
  backups/
    2024-01-15-10-00-00/    # Timestamped backup
      state.json
      tasks.json
      specs/
      questions/
      decisions/
      plans/
    2024-01-15-11-30-00/
      ...
```

### Backup Retention

| Operation | Retention |
|-----------|-----------|
| Auto-migration | 10 most recent |
| `--force` install | 5 most recent |
| Manual backup | Unlimited (user managed) |

### Manual Backup

Create manual backup before risky operations:

```bash
# Create timestamped backup
# no backup CLI command — use git: git add .hyperflow && git commit -m "before-major-refactor"

# List backups
ls .hyperflow/backups/

# Restore backup
# Restore from git: git checkout <commit> -- .hyperflow/
```

## Migration Testing

### Testing Migrations

Before applying to production:

```bash
# 1. Create test project
cp -r my-project my-project-test

# 2. Test migration
cd my-project-test
opencode-hyperflow doctor --migrate --approve

# 3. Verify functionality
/hf-verify (inside OpenCode)
/hf-status (inside OpenCode)

# 4. If successful, apply to production
cd ../my-project
opencode-hyperflow doctor --migrate --approve
```

### Migration Fixtures

Test migrations with fixtures:

```bash
# Test v1 to v2 migration on fixture
opencode-hyperflow doctor --target ./fixtures/v1-project --migrate

# Verify migrated data
/hf-status (inside OpenCode) --target ./fixtures/v1-project
```

## Troubleshooting Migrations

### Migration Fails

```bash
# Check migration status
opencode-hyperflow doctor --json | jq '.migrations.last'

# View migration log
cat .hyperflow/migrations.json

# Restore from backup
cp -r .hyperflow/backups/$(ls -t .hyperflow/backups/ | head -1)/* .hyperflow/
```

### Schema Validation Errors

```bash
# Validate specific file
opencode-hyperflow doctor --validate .hyperflow/state.json

# Fix validation errors by editing
vim .hyperflow/state.json

# Or restore from backup
cp .hyperflow/backups/.../state.json .hyperflow/
```

### Version Mismatch

```bash
# Check schema version
cat .hyperflow/state.json | jq '.version'

# Check CLI supported versions
opencode-hyperflow --version --schema-support

# Upgrade CLI if needed
npm install -g opencode-hyperflow@latest
```

## Best Practices

### Before Major Changes

1. **Create backup**: `git add .hyperflow && git commit -m "backup"`
2. **Commit to git**: `git add .hyperflow && git commit`
3. **Test migration**: Use a copy of the project
4. **Review changes**: Check migration plan in doctor output

### During Migration

1. **Don't interrupt**: Let migration complete
2. **Check output**: Review migration diagnostics
3. **Verify result**: Run `doctor` and `verify`

### After Migration

1. **Test workflow**: Run through typical commands
2. **Check artifacts**: Verify all specs, tasks, plans intact
3. **Clean old backups**: Remove unnecessary backups
4. **Document changes**: Update team on schema changes

## Migration Reference

### Migration File Format

```typescript
// migrations.json
{
  "version": 1,
  "migrations": [
    {
      "id": "MIG-0001",
      "fromVersion": 1,
      "toVersion": 2,
      "name": "add-task-priorities",
      "appliedAt": "2024-01-15T10:00:00Z",
      "status": "applied",
      "diagnostics": ["Added priority field to 12 tasks"]
    }
  ]
}
```

### Migration Registry

Built-in migrations:

| Migration | From | To | Description |
|-----------|------|-----|-------------|
| MIG-0001 | 1 | 2 | Add task priorities |
| MIG-0002 | 2 | 3 | Split tasks.json into directory |

## Future Migrations

### Planned Schema Changes

Version 2 (planned):
- Add task priorities
- Add parallel execution metadata
- Add fuzz test results

Version 3 (planned):
- Restructure tasks into directory
- Add migration history to state
- Add artifact checksums

### Deprecation Schedule

| Feature | Deprecated | Removed |
|---------|------------|---------|
| tasks.json single file | v2 | v3 |
| string phase values | v2 | v3 |
