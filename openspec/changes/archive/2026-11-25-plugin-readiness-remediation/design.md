# Design

## Context

See `proposal.md` — Why. The reviewed commit is `3a7a471`; the current classifier, tool guard, plan writer, task generator, posture parser, and release check are the surfaces this change repairs. The project has no runtime dependencies beyond `zod` and `@opencode/plugin`, and this change adds none. The scheduler, the install registration form, the state schema, and the package version (`0.1.0`) are unchanged.

## Goals / Non-Goals

**Goals:**
- Close every critical and required finding from the review in one coherent change.
- Make the fixes structural where the finding is structural: effect declarations on tools, a layered command resolver, one task-append helper, one release-gate runner per category.
- Keep the full gate green and prove each new refusal with a test that fails when the refusal is removed.

**Non-Goals:**
- Rewriting the already-landed commit or its history.
- Removing the `shell` operation or denying all shell commands by default; ordinary development commands remain permitted by the phase table.
- Parsing arbitrary shell grammar. The resolver covers the forms models actually write and fails safe (unknown → `shell`, never deploy).
- Real registry installs during the release gate; the gate must be deterministic and offline.
- Bumping to `1.0.0`, tagging, or publishing.
- Changing the scheduler, merge algorithm, or on-disk schema.

## Decisions

### D1: Deploy denial is a layered resolver, not a pattern list

**Decision.** Split the classifier into a pipeline under `src/core/shell/`:

1. `segments.ts` — quote-aware splitting of `&&`, `||`, `;`, newlines, pipes, and `$()`/backticks (existing logic, extracted).
2. `wrappers.ts` — strip launchers and their flags/values (`sudo`, `doas`, `env`, `time`, `nohup`, `exec`, `command`, `builtin`, `timeout`, `xargs`) and unwrap `npx`, `pnpm dlx`, `bunx`, `yarn dlx`.
3. `options.ts` — locate the first positional after an executable while skipping the values of value-taking options for the known CLIs.
4. `rules/` — per-ecosystem resolvers: docker, kubernetes/helm, terraform/pulumi, cloud CLIs, package managers, task runners, interpreters, generic commands.
5. `scripts.ts` — a script target whose basename (without extension) matches `deploy`, `deployment`, or `publish`, reached through a package-manager script, a task-runner target, an interpreter, `source`, `.`, or direct execution, resolves to deploy.
6. `classify.ts` — runs every segment and indirect form (`sh -c`, `eval`, `find -exec`, `$()`, backticks) and returns the most severe operation.

The public module `src/plugin/shell-classifier.ts` becomes a re-export so existing imports and tests keep their paths.

**Coverage added:**

| Form | Example | Resolves to |
|---|---|---|
| Option value before subcommand | `docker compose -f docker-compose.yml up -d`, `docker compose --profile prod up` | deploy |
| Docker cluster mutation | `docker stack deploy`, `docker service update/create/rollback` | deploy |
| Kubernetes mutation | `kubectl set image`, `kubectl scale`, `kubectl annotate/label`, `kubectl rollout` | deploy |
| Cloud mutation | `aws cloudformation deploy`, `aws ecs update-service`, `aws lambda update-function-code` | deploy |
| Launchers | `npx vercel --prod`, `pnpm dlx wrangler deploy`, `xargs docker compose up` | deploy |
| Timeout flags | `timeout -s KILL 5 docker compose up` | deploy |
| Indirect evaluation | `eval "docker compose up"`, `find . -name x -exec docker compose up \;` | deploy |
| Package-manager script | `npm run deploy`, `pnpm run deploy:prod`, `yarn run publish` | deploy |
| Task runner | `make deploy`, `just deploy` | deploy |
| Interpreter script | `bash scripts/deploy.sh`, `node scripts/deploy.js`, `./scripts/deploy.sh` | deploy |

**Preserved reads:** `rg deploy docs/`, `cat deploy.md`, `echo "docker compose up"`, `git log --grep=deploy`, `docker compose ps`, `kubectl get pods`, `helm template`, `terraform plan`, `pulumi preview`, `npm test`, `npm run build`.

**Why not regex?** The current bypasses are precisely the cases a substring list cannot express without false positives. **Why not a shell parser dependency?** The project keeps its runtime dependency set minimal, and the grammar needed here is small. **Why not deny all `shell` in implementation?** That would break the workflow’s normal commands; deploy must be recognized specifically.

Deploy detection runs before the phase evaluator, so a deny is reported as a deploy refusal and audited, not as a generic shell denial.

### D2: Tool effects are declared on the registry entry

**Decision.** Add a required `effect` field to `ToolEntry`:

```ts
effect: "read" | "edit-hyperflow" | "shell";
effectTarget?: string; // the artifact path a write must be checked against
```

The registry is the single source of truth; the guard builds a name→effect lookup once and classifies the call from the entry instead of a hand-maintained map in `hooks.ts`. Every entry must declare an effect, enforced by the registry contract test. A namespaced call (`hyperflow_hf_write_state`) is normalized before lookup.

Classification:
- Writers of state or project artifacts → `edit-hyperflow` with the path or path prefix they write (`hf_write_plan` → `.hyperflow/plans/**`, `hf_write_tasks` → `.hyperflow/tasks.json`, `hf_activate_plan` → `.hyperflow/state.json`, atomic spec/question/decision writers, test map, CI, release, handoff).
- Command executors (`hf_run_tests`, `hf_run_bdd`, `hf_run_lint`, `hf_run_typecheck`, `hf_run_coverage`, `hf_run_fuzz`, `hf_run_ablation`, `hf_doctor` if it executes configured commands) → `shell`.
- Read-only tools (`hf_read_state`, status/export/metrics readers, drift/security readers) → `read`.
- The approval-payload and approval-resolution refusals remain in the guard, before effect evaluation.

**Alternative rejected:** keep a `Record<string, string>` map in `hooks.ts` and add a test. That is what exists; it drifts because a new tool defaults to read. A required field makes the compiler and the registry test force a decision.

### D3: A configured command is deploy-checked at the spawn seam

**Decision.** `hf_run_tests` classifies its resolved command before spawning. A deploy returns a structured refusal (`refused: true`, a message naming the command, no process) and appends `deploy.refused` to the audit log when the project is readable. Every other command runner funnels through `hf_run_tests`, so one check covers `hf_run_tests`, BDD, lint, typecheck, coverage, browser, and lifecycle-generated test runs.

**Why here and not only in the guard?** The guard sees `{kind: "unit"}` and no command; the command is resolved inside the tool from `test-map.json`. A hostile or mistaken test map would otherwise route a deploy through the tool surface, which the requirement forbids.

### D4: Plans never synthesize dependencies

**Decision.**
- `hf_write_plan` writes `task_dependencies` only when the planner supplies a complete map. It validates the map as today (complete keys, known specs, no self-edge, no cycle) and writes nothing on failure.
- With no map, the plan is written without the field. A multi-task plan then remains undeclared, and `/hf-tasks` refuses as designed.
- `runPlanCommand` and `runReplanCommand` accept an optional `taskDependencies` for programmatic callers and tests; `/hf-plan` passes none by default.
- `/hf-replan` builds its map by inheriting the superseded plan's entries for specs that remain in the new `related_specs`. A spec introduced by the re-plan stays undeclared. An explicit map passed to the command replaces the inherited one.
- The packaged `/hf-plan` prompt already instructs the model to pass a complete map; update `/hf-replan` to say the same, including inheritance.

**Why inheritance?** Re-planning for feedback must not silently reorder work or destroy an explicit independence decision; that is a regression in the artifact, not a re-evaluation.

**Why not keep the serial default?** It invents edges the planner never stated, mis-orders work by spec-file order, and defeats the declaration gate that makes undeclared graphs refuse. The design’s accepted trade-off is that old plans require a declaration before task generation.

### D5: One append helper owns graph provenance and repository binding

**Decision.** Move the duplicated `appendTask` from `bugfix.ts` and `refactor.ts` into `src/tools/tasks.ts` as `appendGeneratedTask(repository, task)`. It:
- preserves `dependenciesDeclared` and the existing `blocked`/`completed` lists,
- binds the appended task to the workspace primary when it names no repository (refusing an unregistered name),
- writes through `ArtifactRepository.writeTasks`, which validates the schema.

Both change workflows call it. `hf_update_task` and the lifecycle already spread the whole file and preserve the marker; add regression tests for all three paths.

### D6: Agent posture fails closed

**Decision.** Replace the indentation-sensitive line scan with a parser that handles every declaration form the host accepts:
- Find `permission:` at any indentation, in block form or with a flow-map value on the same line (`permission: { edit: allow }`).
- Read block entries by relative indentation, so two spaces, four spaces, or tabs work.
- Parse scalar values, inline flow maps (`edit: { "*": allow }`), and block maps.
- Strip a trailing `# comment` from an unquoted scalar before comparing.
- Normalize quoted keys and values.
- An `edit`/`bash` value must be `ask` or `deny`; a map entry must be `ask` or `deny`. Any `allow` is a violation. A declaration that cannot be interpreted (malformed flow map, empty value with no children, duplicate conflicting entries) is a violation, not a skip.
- `read: allow` remains valid.

**Alternative rejected:** add a YAML dependency. The frontmatter forms are simple, and a focused parser keeps the fail-closed behavior testable. The parser is tested against the three confirmed bypasses (`permission: { edit: allow }`, 3/4-space indentation, `edit: allow # comment`) as planted violations.

### D7: Release history claims are checked, not trusted

**Decision.** Add pure helpers to `scripts/docs-check-lib.mjs`:
- `changelogCurrentSection(markdown)` — the section for `[Unreleased]` or the manifest version, whichever is the current release section.
- `claimedSchemaVersion(section)` and `claimedToolCount(section)` — extract explicit claims.
- `futureTenseClaims(section)` — `is planned`, `will contain`, `will be built`, `will ship`.
- `registryEntryCount(source)` — count the `entry("` declarations in `src/plugin/tool-registry.ts`.

`scripts/check-docs.mjs` fails when a schema or tool-count claim differs from `CURRENT_SCHEMA_VERSION` / the registry count, or when the current section describes shipped work in the future tense. Helpers get planted-fixture tests, matching the existing docs-check test style.

The Unreleased section is rewritten to describe the shipped `0.1.0` set and to keep the `1.0.0` note separate from feature claims.

### D8: The release gate materialises the tarball locally

**Decision.** Replace the network install in the packed-install check:
1. `npm pack --json --pack-destination <temp>` builds the tarball.
2. Extract it with `tar -xzf` into a temporary extraction directory and move `package/` to `<project>/node_modules/opencode-hyperflow`. If `tar` is unavailable, materialise the file list from `npm pack --dry-run --json` by copying those paths from the checkout; report the mode in the check detail.
3. Symlink each direct runtime dependency of the packed manifest (`zod`, `@opencode/plugin`) from the checkout's `node_modules` into the temp project's `node_modules`. Node realpaths the package, so transitive dependencies resolve from the checkout.
4. Run the installed `dist/cli.js install` and import the installed shim, asserting `id === "hyperflow"` and a `setup` function.

**Why not `npm install`?** It needs registry access or a warm cache and pulled 273 packages in the previous gate. **Why not a pure-JS tar reader?** npm tarballs use PAX/GNU extensions for long paths; a correct reader is more code than the value it adds. `tar` is present on Linux, macOS, and modern Windows; the file-list fallback covers the rest.

**Security.** The tarball is produced from this checkout. Extraction still targets a temp directory and the check verifies the expected `package/` root before moving it.

### D9: Decompose the three oversized modules

- `src/core/shell/` as in D1; each module stays under ~250 lines, and `shell-classifier.ts` re-exports the public API.
- `src/tools/configured-tests.ts` receives `CONFIGURED_TEST_KINDS`, `ConfiguredTestKind`, `ConfiguredTestRunOptions`, `ConfiguredTestRunResult`, and `hf_run_configured_tests`; `testing.ts` re-exports them so the public surface is unchanged. This drops `testing.ts` below 1,000 lines.
- `scripts/release-checks/` receives fixture helpers, assertions, the packed-install materialiser, and the three check groups. `release-check.ts` keeps the runner, the check list, evidence writing, and the CLI. Target: under 300 lines.

These are behaviour-preserving and verified by the existing gate.

### D10: Correct the stale details in the same pass

- Remove the duplicated deploy branch in `createToolGuard`.
- Raise the scheduler concurrency test delay from 40 ms to 100 ms.
- Rename the packed-check function to match its check name.
- Read the fixture package version from `package.json` rather than hardcoding `0.1.0`.
- Update `hf-review.md` to pass a `kind` to `hf_run_tests`.
- Update `docs/safety.md`, `docs/commands.md`, `docs/schemas.md`, `docs/tools.md`, and `docs/troubleshooting.md` for the new refusal and plan behaviour.

### D11: Plan activation cannot grant approval

**Decision.** `hf_activate_plan` stops writing `approvals.planApproved`. Before making a plan active it requires `state.approvals.planApproved === true`, which is recorded only by the human-initiated, kernel-mediated command path (`/hf-plan --approve`, `/hf-replan --approve`). Without it the tool returns a structured refusal and leaves the plan and state unchanged. The registry entry declares `effect: "edit-hyperflow"` targeting `.hyperflow/state.json`, so the phase rules apply as well.

The `/hf-plan` prompt no longer tells the model to activate a plan itself; activation is described as requiring the recorded approval, and the tool remains available for programmatic activation after that approval.

**Why not remove the tool?** It is still the API for activating an approved plan, and the command path is not the only legitimate caller. Removing the approval write closes the self-grant while preserving the operation.

**Alternative considered:** refuse `hf_activate_plan` for the model entirely. That also closes the hole, but it removes a legitimate post-approval operation and forces every caller through the command. The recorded-approval precondition is narrower and testable.

### D12: Gate-changing inputs are explicit tokens

**Decision.** Replace `hasWord` for gate-changing decisions:
- `--approve` on `/hf-plan` and `/hf-replan` (and on deep fuzz / reset where an approval is required).
- `--confirm` on `/hf-ship` for the dirty-tree override.
- The first positional token selects a mode: `/hf-implement begin|attempt|complete`, `/hf-fuzz smoke|targeted|deep`, `/hf-ablate soft|task|full`, `/hf-reset task|full|approve`.

A helper `hasFlag(prompt, name)` matches `(^|\s)--name(\s|$)`; `firstToken(prompt)` returns the first non-flag token. A word occurring elsewhere in the prose no longer changes the command's effect. Packaged command bodies document the tokens, and the command registry test pins the negative cases (`/hf-plan design the approve-button flow` must not approve; `/hf-reset is a full rewrite` must not reset everything).

**Why not keep prose matching?** It silently flips approval and destructive-mode gates from a sentence. **Why not a host flag API?** The host command API carries free text only; explicit tokens are the available contract.

### D13: The guard refuses non-read operations before initialization

**Decision.** Resolve the operation first. When the project has no `.hyperflow/state.json` and the operation is not `read`, throw a `STATE_MISSING` refusal that names `/hf-init`. Reads (including stack detection and doctor diagnostics that do not execute commands) continue. No file is written for the refusal, because creating `.hyperflow/` would be the side effect the guard is meant to prevent. The injected context text already says no project may be edited before init; this makes enforcement match it.

**Risk:** a tool that must run before init. There is none on the model surface — init is a command, and the installer runs outside the guard. The command path is tested explicitly.

### D14: A failed setup releases partial registrations

**Decision.** Wrap the setup body in `try/catch`. On failure, run the collected `disposers` in reverse, then rethrow, so a load that fails after registering tools, commands, skills, or hooks leaves none of them live. Add a test that mocks a late registration failure and asserts each earlier registration was disposed. The unload path keeps its existing reverse-dispose behavior.

### D15: Uninstall backs up before any configuration edit

**Decision.** Compute all configuration edits before writing: plugin removal, agent-model removal, and the empty-`agents` prune. If any of them will change the file, create one backup before the first write, even when the plugin registration is already gone. This closes the path where only `.hyperflow/agent-models.json` remains. `--remove-backups` still removes the managed backups for the touched paths.

### D16: Failure reports distinguish refusal from a failed run

**Decision.** `renderCommandBlockers` receives the `CommandOutcome` and branches on `ran`: a preflight refusal says nothing was run; a module that ran and returned `ok: false` says it ran and failed, and lists the blockers. The plugin's `execute` path passes the outcome it already has. Tests cover a preflight refusal and a post-run failure for the same command shape.

### D17: The installer contract documents the opt-in

**Decision.** Keep `--allow-unresolved` (the archived design accepts it), and make the synced contract explicit: the default remains a hard failure with no registration; the opt-in writes the registration, reports a warning, and exits 0; `doctor` still fails until the package resolves. A dry run reports the unresolved package as a warning, writes nothing, and states that a real run would fail. The installer code already behaves this way; the change updates `installer-cli/spec.md`, the CLI help, and the tests that pin the exit codes and JSON warnings.

## Risks / Trade-offs

- **Deploy detection is an arms race** → The resolver covers named ecosystems, launchers, option values, and script targets; new tools need a rule and a test. Unknown commands stay `shell`, and the limitation is documented rather than hidden.
- **Deploy-script matching can deny a legitimate local script** → Only a basename matching `deploy`/`deployment`/`publish` through an interpreter, task runner, or package manager is denied; reading or printing the file stays allowed. The release workflow never needs to run such a script.
- **Reclassifying write tools can refuse a tool an existing flow used in an unexpected phase** → The phase table already permits `edit-hyperflow` in every writing phase; the new refusal only fires where the phase forbids the write, which is the intended contract. Tests cover plan, verification, and release phases.
- **Refusing undeclared plans breaks old multi-task plans** → This is the design’s accepted trade-off. The refusal names the specs; `/hf-replan` inherits existing declarations or the planner supplies new ones. The docs and troubleshooting page state the migration step.
- **Offline materialisation is not a real npm install** → It proves the packed file set, the installed CLI, and the shim import; npm’s own install behaviour is not in scope. The gate states the mode it used.
- **Module splits can change behaviour accidentally** → Each split is mechanical with re-exports; the full suite and release gate run after every split, and no public import path changes.

## Migration Plan

- No state or schema migration. `task_dependencies` remains optional; a plan without it is valid but cannot generate a multi-task graph until re-planned.
- Existing tasks files without `dependenciesDeclared` keep the previous serial behaviour; new graphs set it.
- Rollback is a revert of the change; no on-disk format changes and no data is destroyed.
- Release: the gate changes apply to the next publish; the package version remains `0.1.0` until the separate 1.0 release step.
