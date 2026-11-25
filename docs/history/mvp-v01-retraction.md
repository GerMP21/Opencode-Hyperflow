# MVP v0.1 Completion — RETRACTED

> **This document is a retraction, not a completion report.**
> It previously claimed that MVP v0.1 was complete. That claim was false. This file now records what was claimed, what was true, and what was not, so that anyone who read the original has an accurate correction.

**Original document**: `MVP_V01_COMPLETION.md`, dated 2026-05-19, titled "MVP v0.1 Implementation Completion", status "✅ COMPLETE".
**Retracted**: 2026-11-19, during the v1.0 parity work.
**Replacement**: [`openspec/changes/archive/2026-11-24-v1-parity-opencode-2/`](openspec/changes/archive/2026-11-24-v1-parity-opencode-2/) — the proposal, design, 17 capability specs and 80 tasks that describe the real state and the path forward.

## What the original document claimed

| Claim | Verdict |
|---|---|
| "Status: ✅ COMPLETE" | **False** |
| "TypeScript compilation: ✅ Clean" | **True** |
| "Build: ✅ Successful" | **True** |
| "All 86 tests: ✅ Passing" | **True in spirit, wrong in number** — the suite was green, but it measured the deterministic core only |
| Phases 1–7 created a complete LLM foundation, agent loader, prompt builder, response parser, agent orchestrator and artifact adapter under `src/core/llm/` and `src/core/agents/` | **False** — `src/core/llm/` has never existed. `src/core/agents/` contains one 33-line pass-through. None of the 14 described files are in the repository |
| "MVP v0.1 is production-ready for the core PRD-to-implementation workflow" | **False** — 7 of the 21 commands had no implementation, the shipped tool wrappers were broken, and the plugin exposed zero hooks |

## What was actually true in May 2026

The deterministic core was real, and it is the reason this project was worth continuing:

- **Artifact repository** — atomic writes, backups, a PID-owned lock with stale takeover, deterministic sequential IDs, duplicate rejection, and a JSONL audit log.
- **Schema layer** — the 21-phase state model, the legal-transition table, and a migration registry that scrubs legacy keys and recovers an unreadable state into `BLOCKED`.
- **Installer and doctor** — idempotent installation, a conflict policy with backups, partial-install rollback, and a diagnostics command.
- **Adapters** — stack detection across TypeScript, Python, Go and Rust, project-convention detection, and dynamic test-library selection.
- **Tool implementations** — PRD ingestion and atomization, planning, task graphs, test mapping, fuzz, ablation, drift detection, quality scoring, security audit, CI generation, handoff and compaction.
- **A headless test suite** — 27 files, still green today.

## What was missing or broken

| Area | Reality in May 2026 |
|---|---|
| Plugin integration | The package exported no plugin factory, so the registered package exposed **zero hooks**; all seven plugin files used the OpenCode 1 signature, which does not load on OpenCode 2 |
| Tool surface | 37 copied wrapper files for a 36-tool inventory; **20** called the real functions with the wrong argument shape or read result fields that do not exist. The tree was copied rather than compiled, so none of it was ever type-checked |
| Commands | **7 of 21** had no implementation: `implement`, `next`, `loop`, `ship`, `handoff`, `bugfix`, `refactor`. The rest were prompt text that asked the model to behave rather than code that checked |
| Agents | 11 of the PRD's 16 installed; 5 absent, 3 of them referenced by shipped commands that pointed at nothing |
| Skills | 13 of the PRD's 34 installed |
| Quality gates | 11 evaluated, 6 never produced, 3 decided by file existence rather than by the authoritative record |
| Workflow kernel | Written, exercised by one test, and called by no command. Six phases — including `SHIP_READY` and `HANDOFF_READY` — were unreachable |
| Safety | Deploy denial was a substring match; 4 of 9 phase-scoped rules were unenforced; 8 of 11 agents declared `edit: allow` against an "ask" default |
| Doctor | Fabricated its own numbers, reporting the larger of the real count and a fixed minimum, so an install with 11 agents reported 16 — and a test asserted the fabricated value |
| Documentation | A second, never-shipped tree of stub assets existed alongside the shipped one, and the passing inventory test asserted the stub markers — so filling the assets in correctly would have turned the suite red |
| The workflow on its own PRD | The repository ingested its own PRD and atomized it into **zero** artifacts |

## Why it matters

Two failure modes to name, because the second is the more dangerous one:

1. **Documentation ahead of code.** The completion document described a system that did not exist. The fix is a single source of truth for status, with the shipped state and the target state kept visibly distinct.
2. **A green suite measuring the wrong tree.** The inventory test asserted that assets carried `status: scaffolded` — the suite was green because the product was a stub. A green suite must fail when the product is missing.

Both are now addressed structurally: the v1.0 plan replaces the stub tree with one shipped tree and inverts the inventory test so that it fails when an asset is a stub, and the documentation set states the shipped state and the target state separately on every page.

## See also

- [README.md](../../README.md) — the current state of the project, and the gap to the target
- [architecture.md](../architecture.md) — the architecture as it will be
- [openspec/changes/archive/2026-11-24-v1-parity-opencode-2/proposal.md](../../openspec/changes/archive/2026-11-24-v1-parity-opencode-2/proposal.md) — what the v1.0 change covers, and the sixteen decisions behind it
