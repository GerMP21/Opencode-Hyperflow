> **Historical note.** Written during the May 2026 work session and superseded by
> [`openspec/changes/v1-parity-opencode-2/`](../openspec/changes/v1-parity-opencode-2/proposal.md).
# Learnings

## Conventions
- StateSchema is strict; canonical state only includes: name, root, languages, frameworks, packageManager, ci, stackStatus
- Stack/test details belong in StackDetectionSchema / TestMapSchema, not canonical state
- PRD path normalization must handle Windows backslashes and preserve external-path rejection
- Implementation + Test = ONE task; never separate

## Decisions
- Preserve strict canonical state; migrate/scrub stale keys instead of broadening schema
- PRD idempotency: derived files (source.md, index.json, extracted-summary.md) may be overwritten; atomic artifacts (SPEC-*, Q-*, DEC-*) must not be silently overwritten
- PRD ingestion paths should normalize backslashes for user-supplied relative inputs before resolution, but keep absolute paths authoritative
- `runLoadPrdCommand` and `PrdIngestor` should forward the resolved ingestion path instead of re-resolving the raw request path
- Legacy v1 state must be normalized in migration/repository paths before `StateSchema.safeParse()` so strict canonical parsing still rejects unknown fields while accepting known stale project keys

## Issues
- `hf_validate_specs` wrapper expects `result.valid/result.specs.length` but implementation returns `{ ok, specCount, errors, warnings }`
- `runLoadPrdCommand` proceeds without state; command template says stop

## Learnings
- `hf_validate_specs` wrapper and tracked `.opencode` copy now map `result.ok` to `success/valid` and `result.specCount` to `specCount`; installer verification confirms the generated asset stays in sync.
- `runLoadPrdCommand` must read `ArtifactRepository.readState()` before any PRD ingestion work so `/hf-load-prd` can fail fast with `Run /hf-init first` and avoid creating `.hyperflow/prd/*` artifacts when the workflow has not been initialized.

## Problems
- None yet

- Task 5 verification: targeted regression command passed with 30/30 tests; evidence in .sisyphus/evidence/task-5-targeted-regression.log. Full bun test suite was captured in .sisyphus/evidence/task-5-full-suite.log and exited 1 with 119 pass / 3 fail due Bun attempting to execute generated/template tool files: fixtures/empty-project/tools/hf_write_atomic_spec.ts unsupported legacy HTML comment syntax, plus missing opencode-hyperflow/dist/tools/prd.js imports from dist/assets/opencode/tools/hf_write_atomic_spec.ts and src/assets/opencode/tools/hf_write_atomic_spec.ts.
