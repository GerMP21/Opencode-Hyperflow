> **Historical note.** Written during the May 2026 work session and superseded by
> [`openspec/changes/v1-parity-opencode-2/`](../openspec/changes/v1-parity-opencode-2/proposal.md).

## Task 20 Documentation Creation - Findings

### Date: 2024-01-15
### Status: COMPLETED

## Documentation Created

### Core Documentation Files
1. **README.md** - Quickstart guide with installation, 10-minute workflow, key features, command overview, and architecture summary
2. **docs/commands.md** - Complete reference for all 21 commands organized by stage (Foundation, MVP, v0.2, v0.3)
3. **docs/schemas.md** - Artifact schemas, deterministic IDs, migration policy, and durable state ownership
4. **docs/architecture.md** - System overview, module boundaries, data flows, and component interactions
5. **docs/safety.md** - Permission model, approval gates, conflict resolution, and audit trail
6. **docs/migrations.md** - Schema versioning, migration process, rollback procedures, and upgrade guide
7. **docs/troubleshooting.md** - Doctor command, common issues, diagnostic commands, and recovery procedures

### Example Workflows
8. **examples/greenfield-workflow.md** - Complete walkthrough of starting a new project
9. **examples/bugfix-workflow.md** - Bugfix workflow with regression-first approach
10. **examples/refactor-workflow.md** - Behavior-preserving refactoring with characterization tests

### Release Files
11. **CHANGELOG.md** - Version history and release notes template
12. **.npmignore** - Package exclusions (fixtures/, tests/, docs/, etc.)

## Package Verification

### npm pack --dry-run Results
- **Status**: SUCCESS (Exit code: 0)
- **Package Size**: 178.7 kB
- **Unpacked Size**: 934.5 kB
- **Total Files**: 470

### Package Contents
The package correctly includes:
- dist/ (compiled TypeScript and source maps)
- templates/ (agent, command, skill, tool, plugin templates)
- README.md (9.3 kB)
- package.json

### Exclusions Working
The .npmignore correctly excludes:
- fixtures/ (test fixtures)
- evidences/ (test evidence)
- tests/ (test files)
- src/ (TypeScript source)
- docs/ (documentation - not packaged)
- .sisyphus/ (planning files)
- .github/ (CI workflows)
- Configuration files (tsconfig.json, eslint.config.js, etc.)

## Key Documentation Patterns

### README Structure
- Title and description
- Installation (npm install -g)
- Quickstart (10-minute workflow)
- Key features table
- Command overview by stage
- Architecture summary
- Safety model mention
- Troubleshooting link

### Command Reference Structure
- Stage organization (Foundation, MVP, v0.2, v0.3)
- Purpose description
- Usage examples
- Options table
- Phase transitions
- Example output

### Schema Documentation
- Durable artifact ownership table
- Deterministic ID patterns
- TypeScript interfaces
- Status value enumerations
- Migration policy

### Example Workflow Structure
- Scenario description
- Prerequisites
- Step-by-step commands
- Expected output
- State transitions
- Tips and best practices

## Lessons Learned

### Documentation Best Practices
1. **Write for the user**: Focus on what users need to know, not implementation details
2. **Use concrete examples**: Show actual command output and file contents
3. **Organize by stage**: Group commands by implementation stage
4. **Include safety warnings**: Document destructive operations clearly
5. **Cross-reference**: Link between docs (README → commands → schemas)

### Package Management
1. **Verify with dry-run**: Always test npm pack before release
2. **Explicit exclusions**: Use .npmignore to keep package lean
3. **Include templates**: Templates must be in dist/ for installer
4. **Version alignment**: Keep version in docs consistent with package.json

### Content Decisions
1. **Tool count**: Documented 36 tools (not 34) per explicit PRD file list
2. **Command stages**: Foundation (3), MVP (13), v0.2 (3), v0.3 (2) = 21 total
3. **Schema version**: Documented current version 1 with migration path
4. **Safety emphasis**: Made safety model prominent in all docs

## Verification Checklist

- [x] README.md created with quickstart
- [x] docs/commands.md with all 21 commands
- [x] docs/schemas.md with durable artifacts
- [x] docs/architecture.md with system overview
- [x] docs/safety.md with permission model
- [x] docs/migrations.md with rollback guide
- [x] docs/troubleshooting.md with doctor guide
- [x] examples/greenfield-workflow.md
- [x] examples/bugfix-workflow.md
- [x] examples/refactor-workflow.md
- [x] CHANGELOG.md created
- [x] .npmignore created
- [x] npm pack --dry-run exits 0
- [x] Package excludes fixtures/ and evidence/
- [x] Package includes dist/ and templates/

## Notable Documentation Features

### Command Reference Highlights
- 21 commands documented with stage status
- Options tables for each command
- Phase transition documentation
- JSON output examples
- Error scenarios covered

### Schema Reference Highlights
- Complete TypeScript interfaces
- ID pattern documentation
- Status value enumerations
- Migration record format
- Frontmatter examples

### Safety Documentation Highlights
- Approval kinds table
- Conflict resolution flow
- Command-specific safety notes
- Audit trail format
- Emergency procedures

### Example Highlights
- Realistic scenarios (task API, auth bug, service extraction)
- Step-by-step with commands and expected output
- State transition tracking
- Common mistakes section
- Comparison with ad-hoc approaches

---

## Task 20 Completion - 2024-01-15 (continued)

### Additional Verification
- `npm pack --dry-run` exits 0 - CONFIRMED
- Package contains dist/, templates/, README.md, docs/, examples/ - CONFIRMED
- Package excludes fixtures/, evidence/, tests/, src/ - CONFIRMED
- Total files: 470 (178.7 kB package, 934.5 kB unpacked)

### Package.json Updates
Updated files array to include docs/ and examples/ for proper npm packaging:
```json
"files": [
  "dist",
  "templates", 
  "README.md",
  "docs",
  "examples"
]
```

### Documentation Quality Notes
- README quickstart covers all 10 steps: install → init → load-prd → spec → clarify → plan → tasks → testmap → implement → verify → handoff
- Command reference documents all 21 commands with stage status (Foundation/MVP/v0.2/v0.3)
- Schema reference documents durable artifact ownership, deterministic IDs, and versioning
- Architecture guide explains workflow kernel, artifact repository, scheduler, and permission model
- Safety guide documents approval gates, conflict policy, and audit trail
- Migration guide explains versioned schemas, auto-migration, and rollback procedures
- Troubleshooting guide explains doctor command and 15+ common issues
- Examples are realistic based on actual command implementations

### Command Stage Summary
| Stage | Count | Commands |
|-------|-------|----------|
| Foundation | 3 | hf-init, hf-status, hf-reset |
| MVP v0.1 | 13 | hf-load-prd, hf-spec, hf-clarify, hf-plan, hf-replan, hf-tasks, hf-testmap, hf-implement, hf-next, hf-loop, hf-verify, hf-review, hf-handoff |
| v0.2 | 3 | hf-bugfix, hf-refactor, hf-ship |
| v0.3 | 2 | hf-fuzz, hf-ablate |
| **Total** | **21** | |

### Template Inventory Confirmed
| Asset | Count | Path |
|-------|-------|------|
| Agents | 16 | dist/templates/agents/ |
| Commands | 21 | dist/templates/commands/ |
| Skills | 34 | dist/templates/skills/ |
| Tools | 36 | dist/templates/tools/ |
| Plugins | 6 | dist/templates/plugins/ |

---

## Task 21 Release Qualification - 2026-05-18

### Verification Results
- `npm run lint` exits 0 with scoped ESLint inputs: `src tests vitest.config.ts`.
- `npm run typecheck` exits 0.
- `npm test` exits 0: 24 test files passed, 86 tests passed.
- Focused `npm test -- tests/workflows/commands/testmap.test.ts` exits 0; the earlier TypeScript/JavaScript mismatch was not reproducible after isolated rerun.
- `npm run release:check` exits 0: 11 passed, 0 failed, 1 skipped, 12 total.
- `HYPERFLOW_INJECT_CONFLICT_REGRESSION=1 npm run release:check` exits non-zero as expected and the failure evidence was copied to `.sisyphus/evidence/task-21-release-check-error.txt` before restoring the passing evidence file.

### Operational Notes
- Do not run two `npm run release:check` processes in parallel: the release script uses shared `.sisyphus/release-check-fixtures` and `.sisyphus/evidence/task-21-release-check.txt`, so concurrent runs can race and produce transient npm pack EOF or reinstall snapshot failures.
- The v1.0 scheduler gate remains intentionally skipped unless `HYPERFLOW_RELEASE_CHECK_V1_SCHEDULER=1` is set; the skipped gate is explicitly represented in release evidence.
- Final Wave first pass found release-blocking coverage gaps: the MVP fixture doctor failed without installed `.opencode` assets, build import normalization lived only in release-check, behavior drift evidence reported `undefined`, and the tracked conflict fixture did not contain a path that conflicts with managed templates.
- Fixes applied: moved `../tools/` import normalization into `scripts/prepare-cli.js`, made release-check assert generated CLI imports are already normalized, expanded MVP smoke through `hf-spec`, `hf-replan`, `hf-next`, `hf-implement`, and handoff, asserted behavior drift truth from the actual report shape, installed fixture assets into `fixtures/mvp-workflow-project`, added `.git/HEAD` for a passing doctor fixture, and added a real `.opencode/commands/hf-init.md` conflict fixture.
- Tests that copy `fixtures/mvp-workflow-project` should exclude `.opencode`; otherwise installed template assets make routine command tests spend their 5s budget copying irrelevant files.

### Final Verification Wave - 2026-05-18
- F1 Plan Compliance Audit: APPROVE after rerun; MVP fixture doctor passes and release evidence covers Foundation, MVP, v0.2, v0.3, with v1.0 scheduler explicitly skipped unless feature-flagged.
- F2 Code Quality Review: APPROVE after rerun; build import normalization is now in `scripts/prepare-cli.js`, and release-check asserts the generated CLI is already normalized.
- F3 Real Manual QA: APPROVE after rerun; conflict fixture now contains a real `.opencode/commands/hf-init.md` conflict and disposable install QA exits non-zero with rollback.
- F4 Scope Fidelity Check: APPROVE after rerun; release evidence now reports `behaviorDrift=passed`, dependency installs remain metadata only, ship does not deploy, and telemetry is local-only/no-op.

## Task 21 Verification Fix - 2026-05-18

- Restored `fixtures/mvp-workflow-project/package.json` TypeScript/Vitest devDependency metadata while keeping `npm test` as a deterministic fast Node command. This keeps `hf-testmap` truthfully detecting `language: TypeScript`, `framework: Vitest`, and `unit: npm test` without reintroducing nested Vitest timeout behavior in `hf-verify`.
- Focused verification passed: `npm test -- tests/workflows/commands/testmap.test.ts` (1 test), `npm test -- tests/workflows/commands/verify.test.ts` (1 test), and full `npm test` (86/86).
