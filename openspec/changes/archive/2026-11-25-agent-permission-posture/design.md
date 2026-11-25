# Design

## Context

Agent frontmatter uses an OpenCode `permission` block, for example:

```yaml
permission:
  edit: allow
  bash:
    "*": ask
  read: allow
```

`src/installer/asset-reader.ts` reads assets as text but does not parse permissions. `scripts/check-docs.mjs` validates version/status only. `tests/assets/inventory.test.ts` validates mode/name/description and command agents, not permissions. The docs assert a posture no check enforces.

## Goals / Non-Goals

**Goals:**

- The installed agents obey the documented posture.
- A future asset cannot silently widen it.
- Install, doctor, release check, and tests agree.

**Non-Goals:**

- Per-path permission maps beyond rejecting a wildcard allow.
- Changing the host's permission model.
- Removing `bash` from agents that need it; they keep `ask`.

## Decisions

### D1: Allowed values

`read: allow`; `edit: ask|deny`; `bash: ask|deny`. A `bash` map is allowed only when every value is `ask` or `deny`; any `allow` fails. `edit` as a map follows the same rule. The validator returns the file, the key, and the value.

### D2: One validator, three callers

Add `validateAgentPosture(files)` next to the asset reader. Call it from:
- `installHyperflow` before writing (a packaged violation aborts the install);
- `doctor` for installed files (a user-widened file fails the check);
- `scripts/release-check.ts` and `tests/assets/inventory.test.ts` (so a build cannot ship one).

### D3: Fix the shipped files

Set `edit: ask` on the eight agents that currently allow, keep `deny` on the seven read-only agents, and set `bash: ask` on `build-engineer` and `test-strategist` (keeping any specific allowlisted read-only commands such as `git status` if the host supports them; a specific allow for a safe command is acceptable only if the docs name it — otherwise keep `ask`).

### D4: Docs tell the truth

Update `docs/agents.md` and `docs/safety.md` to list the read-only agents that deny edits (seven, not two) and to state that an `allow` declaration is rejected. Add a table of agent → edit/bash posture generated from the files so it cannot drift again.

### D5: Friction is the point

`build-engineer` will prompt on each edit or shell command under `ask`. That is the documented default. A user who wants fewer prompts narrows the host policy, not the shipped agent file.

## Risks / Trade-offs

- **More prompts during implementation** → intended; the posture is explicit and the user can narrow it in their own config.
- **The host's permission schema may change** → the validator is a small parser with a test; a schema change is a visible failure.
- **Specific safe commands** → allow only if documented; otherwise `ask`.
