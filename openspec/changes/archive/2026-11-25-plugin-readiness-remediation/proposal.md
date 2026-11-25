# Proposal

## Why

Commit `3a7a471` closed the plugin-readiness audit and passes its full gate, but the post-implementation review found two safety-contract violations and three correctness defects that block a 1.0 release:

- The deploy wall only recognizes canonical commands. `docker compose -f docker-compose.yml up -d`, `docker stack deploy`, `kubectl set image`, `npx vercel --prod`, `npm run deploy`, and `bash scripts/deploy.sh` all classify as ordinary `shell`, which the implementation and verification phases permit without any approval. The synced requirement explicitly forbids deploy **script invocation** and composed forms.
- `hf_activate_plan` is callable by the model and writes `approvals.planApproved = true`, so the model can grant the plan approval that the kernel gate then accepts. It is classified as a read operation and is absent from the privileged set.
- `/hf-plan` fabricates a serial dependency chain that the planner never declared, and `/hf-replan` replaces a declared-independent plan with that fabricated chain. This contradicts the design rule that absent dependency data is *undeclared*, not a default order, and it keeps the default command flow serial, defeating the purpose of the task-graph change.
- `bugfix` and `refactor` append a task by rebuilding `tasks.json` without the `dependenciesDeclared` marker, silently turning a generated graph back into "undeclared" and serialising later scheduler runs.
- The CHANGELOG's Unreleased section still claims state schema v2, 36 tools, and a future v1.0 build, contradicting the shipped schema v1 and 43-tool registry. `docs:check` does not catch it.

The review also confirmed six hardening gaps worth closing in the same pass: the posture parser misses flow-style, non-two-space, and commented declarations; `--allow-unresolved` has no basis in the synced installer spec; the guard permits every non-deploy operation when state is missing; a setup failure leaves earlier registrations live; uninstall can edit the configuration without a backup when only the model entries remain; and command refusal text claims nothing ran after the module ran. Gate-changing command inputs are also derived from prose words (`approve`, `confirm`, `full`), so a sentence can approve a plan or trigger a full reset.

## What Changes

**BREAKING**: destructive and gate-changing command modes now require an explicit token. `/hf-plan`/`/hf-replan` take `--approve`, `/hf-ship` takes `--confirm`, and mode selection uses the first positional token (`/hf-reset full`, `/hf-fuzz deep`, `/hf-implement complete`). A word occurring elsewhere in the prompt no longer changes the command's effect.

- **Deploy denial covers the forms the requirement names.** Classification unwraps launchers (`npx`, `pnpm dlx`, `bunx`, `xargs`), skips option values before locating a subcommand, understands deploy-script invocations (`npm run deploy`, `make deploy`, `bash scripts/deploy.sh`, `./scripts/deploy.sh`), and adds the missing mutating subcommands (`docker stack/service`, `kubectl set/scale`, `aws cloudformation/ecs/lambda`, `eval`, `find -exec`, `timeout` flags). Unknown commands remain `shell`, not deploy, and read-only mentions stay read.
- **Every HyperFlow tool declares its effect.** The registry entry gains `effect` (`read`, `edit-hyperflow`, `shell`) and an optional target; the guard derives classification from the registry instead of a hand-maintained map. Artifact writers classify as `edit-hyperflow`, command runners as `shell`, and the compiler plus a contract test force every entry to choose.
- **Plan activation cannot grant approval.** `hf_activate_plan` refuses unless the plan approval is already recorded, and never writes `planApproved` itself. The model cannot use it to open the kernel gate.
- **Configured commands are deploy-checked at the spawn seam.** `hf_run_tests` classifies the command it is about to run and refuses a deploy before spawning, covering test, BDD, lint, typecheck, coverage, browser, and lifecycle-generated runs.
- **Plans never invent dependencies.** `hf_write_plan` writes `task_dependencies` only when the planner supplies it; `/hf-tasks` refuses an undeclared multi-task plan as designed. `/hf-replan` inherits the superseded plan's declarations for retained specs and leaves new specs undeclared, so explicit independence survives re-planning. The `/hf-plan` and `/hf-replan` prompt bodies tell the planner to supply the map.
- **Generated-graph provenance is durable.** A shared task-append helper preserves `dependenciesDeclared`, binds the appended bugfix/refactor task to the primary repository, and keeps scheduler independence after a change-workflow task is added.
- **Agent posture fails closed.** The parser accepts flow style, any indentation, block and inline maps, and trailing comments; it rejects any `allow` for `edit` or `bash` and rejects an unparseable declaration instead of skipping it.
- **The guard refuses writes before initialization.** With no state file, a non-read operation is refused and the message names `/hf-init`; reads still work.
- **Plugin setup releases partial registrations.** If setup fails after registering tools, commands, skills, or hooks, the collected disposers run in reverse before the failure is reported.
- **Uninstall backs up any configuration edit.** The backup is taken whenever the registration, the model entries, or the empty-`agents` object is about to change, not only when a registration was found.
- **Command failures report whether they ran.** A preflight refusal says nothing ran; a module that ran and failed says so. Decision input comes from explicit tokens, never from prose.
- **Release history matches the shipped contract.** The Unreleased section is rewritten for the shipped `0.1.0` feature set, and `docs:check` fails when a changelog claim names a different schema version or tool count, or describes an already-shipped release in the future tense.
- **The release gate is deterministic and offline.** The packed-install check extracts the tarball locally into a temp project and links the runtime dependencies from the checkout, then runs the installed CLI and imports the shim. It no longer needs registry access, and it still proves the packed file set loads.
- **Installer spec and code agree.** The opt-in `--allow-unresolved` behavior and the unresolved-package dry run are written into the installer contract, with doctor still failing until the package is added.
- **Structural clean-up.** The shell classifier is split into focused modules under `src/core/shell/`, the configured-test runner moves out of the 1,000-line `testing.ts`, and `release-check.ts` is split into a runner plus per-category check modules.
- **Stale details corrected**: the duplicated deploy branch, the concurrency-test delay, the misleading shim-check name, the hardcoded fixture version, and the prompt that calls `hf_run_tests` without a `kind`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `safety-approvals`: deploy denial covers script invocations, launchers, and option values; every writing or executing tool declares its effect; configured commands are deploy-checked; the guard refuses non-read operations before initialization; the agent-posture parser fails closed on flow-style, indented, commented, and unparseable declarations.
- `tool-contracts`: a configured command that resolves to a deploy is refused before execution; plan activation cannot grant the plan approval and refuses without a recorded one.
- `parallel-execution`: plan dependencies are declared, never synthesized; re-planning preserves declared independence; the generated-graph provenance marker survives task updates and change-workflow appends.
- `docs-truth`: the release history may not contradict the shipped schema version, tool count, or shipped status, and the documentation check enforces it.
- `release-automation`: the publish gate proves the packed file set without registry access and still runs the installed CLI and imports the entry.
- `installer-cli`: the opt-in unresolved-package install and its dry run are part of the contract; uninstall backs up the configuration before any edit, not only when a registration was found.
- `plugin-host`: a failed setup releases the registrations it already made before the failure is reported.
- `command-surface`: a failure report distinguishes a preflight refusal from a run that failed; gate-changing and destructive options come from explicit tokens, never from a word in the prose.

## Impact

- Safety: `src/plugin/shell-classifier.ts` (split into `src/core/shell/`), `src/plugin/hooks.ts`, `src/plugin/command-registry.ts`, `src/tools/testing.ts`, new `src/tools/configured-tests.ts`.
- Planning and tasks: `src/tools/planning.ts`, `src/tools/tasks.ts`, `src/workflows/commands/plan.ts`, `replan.ts`, `bugfix.ts`, `refactor.ts`, `src/installer/uninstall.ts`, `src/plugin/define.ts`, `src/plugin/tool-registry.ts`.
- Installer: `src/installer/agent-posture.ts`, `src/installer/uninstall.ts`, CLI help.
- Release and docs: `scripts/release-check.ts` (split into `scripts/release-checks/`), `scripts/check-docs.mjs`, `scripts/docs-check-lib.mjs`, `CHANGELOG.md`, `docs/*`, packaged command prompts.
- Tests: classifier, hooks, tool registry, command registry, planning, tasks, scheduler integration, posture, uninstall, host lifecycle, docs check, release check, change workflows.
- No dependency changes. No schema migration. No change to the scheduler algorithm, the install registration form, or the `0.1.0` version.
