# Proposal

## Why

`docs/agents.md` and `docs/safety.md` state the default posture is `read: allow`, `edit: ask`, `bash: ask`, that read-only reviewers deny edits, and that an agent declaring `edit: allow` or `bash: allow` fails the asset check. The shipped files do the opposite in eight cases: `ablation-analyst`, `build-engineer`, `context-steward`, `hyper-conductor`, `planning-master`, `prd-ingestor`, `spec-architect`, and `task-slicer` declare `edit: allow`; `build-engineer` and `test-strategist` declare `bash: allow`. No asset check reads the permission block, so the broader declarations are installed and become the effective host rules. The documented posture is not the shipped posture.

## What Changes

- Set every installed agent to `edit: ask` except the read-only agents, which keep `edit: deny`; set `bash: ask` everywhere `bash` is declared. Remove every `edit: allow` and `bash: allow`.
- Add an asset check that parses the packaged and installed agent frontmatter and rejects `edit: allow` or `bash: allow` (including a `"*": allow` map). Run it in the installer, `doctor`, the release check, and the inventory test.
- Correct the docs to name which agents deny edits and to stop saying "two" when seven do.
- Add a planted-violation test so the check can fail.
- Document the intended friction: the implementation agent prompts for each edit unless the user's host policy narrows it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `safety-approvals`: the default posture is enforced against installed agent declarations, not only documented.

## Impact

- `src/assets/opencode/agents/*.md` (8 edit, 2 bash declarations)
- `src/installer/asset-reader.ts` or a new posture validator, `src/installer/install.ts`, `src/installer/doctor.ts`
- `tests/assets/inventory.test.ts`, `scripts/release-check.ts`
- `docs/agents.md`, `docs/safety.md`
