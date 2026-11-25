# Proposal

## Why

The deploy wall is a substring regex (`src/plugin/hooks.ts:24-37`). `docker compose up -d`, `helm upgrade --install`, `pulumi up`, and `aws s3 sync --delete` are classified as ordinary `shell`, and `shell` is permitted with no approval in `IMPLEMENTATION` (`src/core/permissions.ts:84-100`). The same commands reach execution through `hf_run_tests`, whose `command` argument is arbitrary and whose call the guard treats as a read. Conversely, a read-only `rg deploy docs/` is refused as a deploy. The spec already requires denial by resolved action for composed commands; the implementation does not deliver it.

## What Changes

- Decide deploy denial from the parsed operation (executable plus subcommand), not from a substring, and cover composed and tool-routed forms.
- Remove the generic shell escape hatch from command-running HyperFlow tools: `hf_run_tests` and its siblings SHALL accept a configured test kind or a command that matches the project's test map, never an arbitrary string.
- Keep `shell` permitted only through the host's own permission prompt; a plugin tool MUST NOT bypass it.
- Stop classifying read-only commands as deploy or migration when the word appears as an argument.
- Add an explicit deny for deploy-adjacent operations (`docker compose up`, `helm upgrade --install`, `pulumi up`, `terraform apply`, `kubectl apply`, `aws s3 sync --delete`) and tests for each.
- Record a refusal in the audit log.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `safety-approvals`: deploy denial is decided by the resolved operation; command classification does not false-positive on read-only commands.
- `tool-contracts`: command-running tools accept only configured commands; no plugin tool is a generic shell.

## Impact

- `src/plugin/hooks.ts` (classification, guard), `src/core/permissions.ts` (shell rule)
- `src/plugin/tool-registry.ts` + `src/tools/testing.ts` (`hf_run_tests` and siblings)
- `src/workflows/commands/verify.ts`, `testmap` integration
- `docs/safety.md`, `docs/tools.md`, `docs/commands.md`
- Tests: hook classification, guard, tool contract, release check
