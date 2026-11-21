> **Historical note.** Written during the May 2026 work session and superseded by
> [`openspec/changes/v1-parity-opencode-2/`](../openspec/changes/v1-parity-opencode-2/proposal.md).
# Task 4 artifact repository findings

- `state.json` remains canonical; `active-plan.md` is regenerated from the active plan artifact and is not read as workflow truth.
- State schema v1 has counters for spec/question/decision/plan only. Task IDs are still deterministic by scanning validated `tasks.json` because task storage is a single canonical JSON file.
- Markdown artifacts use JSON-valued frontmatter lines so the repository can round-trip schema-valid arrays, nulls, numbers, and strings without adding a YAML dependency.
- Atomic writes use same-directory temp files plus rename, backups are adjacent timestamp-suffixed copies, and locks use exclusive lock-file creation rather than symlinks for Windows compatibility.
