# Proposal

## Why

A production-readiness review of the shipped v1 feature set found eight places where the written contract and the implementation disagree, plus a release path that cannot produce a reproducible tag. Two of those places are user-visible defects: `status --metrics` is documented but rejected by the parser, and the browser automation server the spec requires has no implementation at all. The package cannot be tagged `1.0.0` while a documented command fails, a specified requirement is absent, and a direct runtime dependency carries a high-severity advisory.

## What Changes

- **`zod` is upgraded** from 4.4.3 to at least 4.6.6, which fixes GHSA-mrhx-c7xc-m3w5 (memory exhaustion while validating oversized constrained collections). The host SDK moves from `^2.3.2` to `~2.3.2`, because the audited host surface — including the experimental `session.wait` — is proven only for the installed minor.
- **`status --metrics` works.** The flag is declared, forwarded to the status command, and the dead `metrics` and `REVIEWED` branches are removed, so the documented telemetry summary is reachable from the CLI as `docs/commands.md` already states.
- **The browser automation server is offered through the host.** When the host exposes an MCP domain and the project has a browser stack, the plugin makes a configured browser automation server available; it never writes a server definition, downloads a driver, or invents a command. The test map records the selected browser framework alongside the command, and a browser run is attributed to the repository that owns it.
- **Per-repository verification is wired end to end.** `/hf-init` detects the stack of every registered repository, and `/hf-verify` writes the per-repository gate roll-up into the primary repository and includes it in the aggregate report. The artifact-ownership requirement is restated as it actually ships: evidence and gates follow ownership; specs, plans and state stay in the primary repository.
- **Phase legality becomes a real table.** The six-pair denylist is replaced by an explicit from→to allowlist covering all 21 phases, including the six prohibited pairs. Every pair not in the table is refused, and the recorded transition is unchanged.
- **Telemetry is versioned and exclusion-aware.** Each recorded event carries the event schema version, a store written under an unsupported version is refused rather than misread, and the summary reports how many observations were excluded and why.
- **Documentation truth is enforced, not asserted.** The documentation check validates gate identifiers, CLI flags, and counts read from the registry rather than hardcoded literals; the README gate name and the installer's command count are corrected.
- **The release is reproducible.** A tag-triggered workflow runs the full gate on a supported-platform matrix, audits production dependencies, and publishes with provenance. The publish step stays a human action, as `release-automation` already requires.
- **Skill registration is type-checked** against the host's `Skill.Info` instead of being erased through `as never`.

No runtime behavior is removed. The only behavior that becomes stricter is phase transition legality: pairs that were previously "legal" by omission are now refused, which is what `workflow-phases` already specifies.

## Capabilities

### New Capabilities

None. Every change corrects or completes an existing capability.

### Modified Capabilities

- `browser-e2e`: the test map records the browser framework; a browser run is scoped to its owning repository; the host MCP domain supplies browser automation without bundling a driver.
- `multi-repo`: per-repository stack detection and gate roll-up are wired into `/hf-init` and `/hf-verify`; artifact ownership is restated as evidence-and-gates-follow-ownership.
- `workflow-telemetry`: the status command exposes the summary; events carry a version; exclusions are counted and reported.
- `workflow-phases`: transitions are an explicit allowlist table for all 21 phases, not a denylist.
- `release-automation`: a tag-triggered publish workflow with provenance, a platform matrix, and a production dependency audit gate.
- `plugin-host`: the host SDK is pinned to the audited minor; skill registration is typed against the host contract.
- `docs-truth`: the documentation check measures gate ids, CLI flags, and registry counts; false claims are removed.
- `installer-cli`: the package command inventory is stated as it ships, and the status command's documented flag is executable.

## Impact

- Dependencies: `zod` (runtime), `@opencode/plugin` range, `package-lock.json`.
- Code: `src/cli/parse.ts`, `src/cli.ts`, `src/cli/commands/status.ts`, `src/tools/telemetry.ts`, `src/tools/testing.ts`, `src/tools/configured-tests.ts`, `src/adapters/test-selection.ts`, `src/workflows/commands/testmap.ts`, `src/core/schemas/index.ts`, `src/core/schemas/transitions.ts`, `src/core/workflow/index.ts`, `src/core/workspace.ts`, `src/workflows/commands/init.ts`, `src/workflows/commands/verify.ts`, `src/plugin/define.ts`, `src/plugin/skill-registry.ts`.
- Contracts: one additive test-map field (`browserFramework`); no state-schema version bump.
- Tooling: `scripts/check-docs.mjs`, `scripts/docs-check-lib.mjs`, `.github/workflows/ci.yml`, new `.github/workflows/release.yml`.
- Docs: `README.md`, `docs/commands.md`, `docs/tools.md`, `docs/troubleshooting.md`, `docs/schemas.md`, `CHANGELOG.md`.
- Not in this change: cutting the `1.0.0` tag or publishing. The change makes both reproducible; performing them stays a human release action.
