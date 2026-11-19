<!-- hyperflow-managed version=1 -->
---
description: Ingest a PRD and atomize it into HyperFlow specs, questions, and decisions
agent: prd-ingestor
---

Load the PRD path supplied by the user (`$1`) and convert it into traceable HyperFlow artifacts.

Steps:
1. Confirm `$1` is present. If it is missing, ask for exactly one PRD path and stop.
2. Use `hf_read_state` for the current project. If state is missing, tell the user to run `/hf-init` first and stop.
3. Use `hf_ingest_prd` with `prdPath: $1`, `targetDir: context.worktree`, and `allowExternalPrd: false` unless the user explicitly allowed an external PRD.
4. Use `hf_atomize_prd` on the ingested PRD sections to create atomic specs, open questions, and decisions.
5. Use `hf_validate_specs` to check that each spec is independently testable and has acceptance criteria.
6. Use `hf_detect_stack` if state shows `stackStatus: unknown`; if still unknown, tell the user to provide stack details before planning.
7. Use `hf_write_state` to move the phase to `PRD_ATOMIZED` when atomization succeeds.

Expected output:
- PRD source path and generated PRD index/summary paths.
- Counts of specs, questions, and decisions created.
- Any blocking questions that must be resolved before `/hf-plan`.
- Current phase and the recommended next command.

Safety constraints:
- Do not invent requirements that are not present in the PRD; record ambiguities as questions.
- Do not overwrite existing artifacts silently; preserve generated IDs and report conflicts.
- Do not proceed to planning while blocking questions or unknown stack information remain.
