# Tasks

## 1. Deploy resolver foundations

- [x] 1.1 Create `src/core/shell/` with `types.ts`, `segments.ts`, `wrappers.ts`, `rules.ts`, and `classify.ts`; move the existing splitting/tokenizing/wrapper logic there, keep `src/plugin/shell-classifier.ts` as the public re-export, and verify `tests/plugin/shell-classifier.test.ts` and `tests/plugin/plugin.test.ts` pass.
- [x] 1.2 Make subcommand lookup skip the values of value-taking options (`docker -f/--file`, `-p/--project-name`, `--profile`, `--env-file`; `kubectl -n/--namespace`, `--context`, `-f/--filename`, `-o/--output`; `helm -f/--values`, `--set`, `-n`; `terraform -var`, `-var-file`, `-target`; `aws --region`, `--profile`) and verify tests for `docker compose -f docker-compose.yml up -d` and `docker compose --profile prod up` classify as deploy.
- [x] 1.3 Fix wrapper stripping for `timeout -s KILL 5 …`, `timeout -k 10 5 …`, and unwrap `npx`, `pnpm dlx`, `yarn dlx`, `bunx`, and `xargs`; verify tests for `timeout -s KILL 5 docker compose up`, `npx vercel --prod`, `pnpm dlx wrangler deploy`, and `xargs docker compose up` classify as deploy.
- [x] 1.4 Add the missing mutating rules: `docker stack deploy`, `docker service create|update|rollback`, `kubectl set|scale|annotate|label`, `aws cloudformation deploy|create-stack|update-stack`, `aws ecs update-service`, `aws lambda update-function-code`; verify each in the classifier table and that `docker compose ps`, `kubectl get pods`, `helm template`, `terraform plan`, `pulumi preview` stay non-deploy.
- [x] 1.5 Add the script-target rule: package-manager `run deploy`/`run deploy:*`/`run publish`, task runners `make|just|task deploy`, interpreters (`bash|sh|zsh|node|python|ruby|php|tsx|ts-node`) over a script whose basename matches `deploy|deployment|publish`, direct `./scripts/deploy.sh`, and `source`/`.`; verify positive cases and that `npm test`, `npm run build`, `cat docs/deploy.md`, `rg deploy docs/`, and `git log --grep=deploy` remain non-deploy.
- [x] 1.6 Classify indirect forms: `eval "<command>"`, `find … -exec <command> ;`, and the existing `sh -c`, `$()`, and backticks; verify a depth limit still stops recursion and that `echo "docker compose up"` stays read.
- [x] 1.7 Add the full positive and negative matrix from the review to `tests/plugin/shell-classifier.test.ts`, including every command listed in design D1, and verify `isDeployCommand` plus the returned operation for each.

## 2. Tool effects and the guard

- [x] 2.1 Add a required `effect: "read" | "edit-hyperflow" | "shell"` and optional `effectTarget` to `ToolEntry`; declare one for every registry entry; verify `tests/plugin/tool-registry.test.ts` asserts the entry count and that every entry declares an effect.
- [x] 2.2 Classify calls from the registry effect instead of `PRIVILEGED_HYPERFLOW_TARGETS` in `src/plugin/hooks.ts`; normalize the host namespace; keep the approval-resolution and approval-payload refusals before effect evaluation; verify `hf_write_plan` is refused in `VERIFICATION` and `hf_run_tests` is refused in `PLANNING`.
- [x] 2.3 Refuse a non-read effect when `.hyperflow/state.json` is absent, naming `/hf-init`, and create no file; verify a test with a runtime whose project has no state, and confirm a read-only call still proceeds.
- [x] 2.4 Remove the duplicated deploy branch in `createToolGuard`; verify lint and the plugin tests.
- [x] 2.5 Classify the command resolved by `hf_run_tests` before spawning; return a structured refusal with the command named and no process for a deploy; verify `hf_run_tests`, BDD, lint, typecheck, coverage, browser, and a lifecycle-generated command are all covered through the same seam.
- [x] 2.6 Append a `deploy.refused` audit event when the configured-command check refuses; verify the audit log records the tool, command, phase, and outcome.

## 3. Approval self-grant, explicit tokens, and failure reports

- [x] 3.1 Remove the `planApproved` write from `hf_activate_plan`; require a recorded plan approval before activation and return a structured refusal otherwise; verify the plan and state are unchanged without approval and activation succeeds after `/hf-plan --approve`.
- [x] 3.2 Declare `hf_activate_plan` as `edit-hyperflow` targeting `.hyperflow/state.json`; verify the guard refuses it in `VERIFICATION` and that the approval flags never change through the tool.
- [x] 3.3 Update `src/assets/opencode/commands/hf-plan.md` so activation is described as requiring the recorded approval and the model is not told to grant it; verify the command prompt test or a content assertion.
- [x] 3.4 Replace `hasWord` gate inputs with `hasFlag` (`(^|\s)--name(\s|$)`) for `--approve`/`--confirm` and `firstToken` for modes; verify `/hf-plan design the approve-button flow` does not approve, `/hf-plan --approve` does, `/hf-reset the full design needs a rethink` does not reset fully, and `/hf-reset full` does.
- [x] 3.5 Update the packaged prompts for `hf-plan`, `hf-replan`, `hf-ship`, `hf-reset`, `hf-fuzz`, `hf-ablate`, and `hf-implement` to document the explicit tokens; verify the existing prompt-content tests and `docs:check`.
- [x] 3.6 Render command failures with the `ran` outcome: a preflight refusal says nothing ran, a post-run failure says it ran and names the blocker; verify both paths in `tests/plugin/command-registry.test.ts` and the plugin execute path.

## 4. Plan dependencies are declared, never synthesized

- [x] 4.1 Change `hf_write_plan` to write `task_dependencies` only when supplied; remove the sequential default; verify present, absent, partial, unknown-spec, self-edge, and cycle cases in `tests/tools/planning.test.ts`.
- [x] 4.2 Add an optional `taskDependencies` to `runPlanCommand` and `runReplanCommand`; make the re-plan inherit the predecessor's entries for retained specs and leave new specs undeclared; verify inheritance, new-spec refusal, and explicit override with a two-spec plus third-spec fixture.
- [x] 4.3 Update `hf-plan.md` and `hf-replan.md` to require a complete map and describe inheritance; verify the prompt content tests.
- [x] 4.4 Update every fixture that relied on the sequential default (release-check journeys, workflow command tests, `tests/tools/tasks.test.ts`, scheduler fixtures) to declare dependencies explicitly or use one spec; verify the full suite passes.
- [x] 4.5 Add a regression test that a two-spec plan with no map is refused by `/hf-tasks` and writes no `tasks.json` or DAG; verify the refusal names both specs.

## 5. Graph provenance and repository binding

- [x] 5.1 Add `appendGeneratedTask` in `src/tools/tasks.ts` that preserves `dependenciesDeclared`, `blocked`, and `completed`, binds the primary repository when the task names none, and refuses an unregistered name; verify its unit tests.
- [x] 5.2 Replace the duplicated `appendTask` in `bugfix.ts` and `refactor.ts` with the shared helper; verify a generated graph keeps its marker and the appended task carries `repo: "root"`.
- [x] 5.3 Add a scheduler integration test: a generated declared-independent graph, a task appended through the change workflow, and a non-terminal update all keep the marker, and the independent tasks still run concurrently.
- [x] 5.4 Document the marker and the append behaviour in `docs/schemas.md` and `docs/troubleshooting.md`; verify `docs:check`.

## 6. Agent posture fails closed

- [x] 6.1 Rewrite the permission parser to accept a flow-style `permission:` value, any indentation, inline and block maps, quoted values, and trailing comments; verify planted violations for `permission: { edit: allow }`, four-space `edit: allow`, and `edit: allow # note`.
- [x] 6.2 Reject an unparseable `edit`/`bash` declaration and any value other than `ask`/`deny`; verify a malformed block fails the check instead of passing.
- [x] 6.3 Verify all 16 shipped agents still pass, and that installer, doctor, and the release gate reject a planted widened agent; run `tests/installer/agent-posture.test.ts`, `tests/installer/install.test.ts`, and `tests/installer/doctor.test.ts`.
- [x] 6.4 Update `docs/safety.md` for the fail-closed parser and the accepted forms; verify `docs:check`.

## 7. Installer, uninstall, and host lifecycle

- [x] 7.1 In `uninstall.ts`, compute every configuration edit first and back up `opencode.json` once before the first write; verify a fixture where the registration is already gone but the ownership record remains creates a backup.
- [x] 7.2 Align `--allow-unresolved` with the installer contract in CLI help, JSON output, and tests: exit 0 with a warning and a failing doctor, dry run warning without writing; verify those three behaviours.
- [x] 7.3 Wrap plugin setup in `try/catch` and dispose collected registrations in reverse on failure; verify a mocked late registration failure disposes every earlier registration and rethrows.
- [x] 7.4 Update `docs/plugins.md` and `docs/troubleshooting.md` for the opt-in install, the dry-run warning, and the setup-failure behaviour; verify `docs:check`.

## 8. Documentation truth

- [x] 8.1 Rewrite the CHANGELOG Unreleased section for the shipped `0.1.0` feature set; remove the schema-v2, 36-tool, and future-tense claims and keep the `1.0.0` note separate; verify a manual read and `docs:check`.
- [x] 8.2 Add pure helpers to `scripts/docs-check-lib.mjs`: current release section, claimed schema version, claimed tool count, future-tense claims, registry entry count; verify planted-fixture tests in `tests/scripts/docs-check.test.ts`.
- [x] 8.3 Wire the helpers into `scripts/check-docs.mjs`; verify a planted changelog with a wrong schema version, a wrong tool count, and "will contain" fails, and the real changelog passes.
- [x] 8.4 Update `docs/safety.md`, `docs/commands.md`, `docs/schemas.md`, `docs/tools.md`, `docs/troubleshooting.md`, and `README.md` for the classifier, plan, posture, token, and install behaviour; verify `docs:check`.

## 9. Release gate and decomposition

- [x] 9.1 Split `scripts/release-check.ts` into `scripts/release-checks/` modules (fixtures, assertions, foundation, workflows, v1, packed-install) and keep the runner under 300 lines; verify `npm run release:check` still reports 22/22.
- [x] 9.2 Replace the network install in the packed-install check with local materialisation: `npm pack`, extract with `tar`, move `package/` under the temp project's `node_modules/opencode-hyperflow`, link the direct runtime dependencies from the checkout, run the installed CLI, and import the shim; verify the check passes with no registry access.
- [x] 9.3 Add the file-list fallback when `tar` is unavailable and report the mode used; verify a forced-fallback run still passes.
- [x] 9.4 Keep and re-verify the missing-dependency refusal case, and add a determinism assertion that two packed-install runs produce the same installed file set.
- [x] 9.5 Update `docs/plugins.md` / `CHANGELOG.md` if the gate description is documented; verify `docs:check`.

## 10. Configured-test extraction

- [x] 10.1 Move `CONFIGURED_TEST_KINDS`, the kinds type, options/result types, and `hf_run_configured_tests` to `src/tools/configured-tests.ts`; re-export them from `src/tools/testing.ts` and `src/tools/index.ts`; verify the tool registry and tests import without change.
- [x] 10.2 Confirm `src/tools/testing.ts` is below 1,000 lines and `tests/tools/lifecycle.test.ts`, `tests/plugin/tool-registry.test.ts`, and the testmap tests still pass.

## 11. Stale details

- [x] 11.1 Raise the scheduler concurrency test delay from 40 ms to 100 ms; verify `tests/tools/task-graph-scheduler.test.ts` passes repeatedly.
- [x] 11.2 Rename the packed-install check function to match its check name; verify the check list and release output.
- [x] 11.3 Read the fixture package version from `package.json` instead of hardcoding `0.1.0`; verify the installer tests pass after a version bump simulation.
- [x] 11.4 Update `hf-review.md` to pass a `kind` to `hf_run_tests` and scan other packaged prompts for the same omission; verify a content assertion and `docs:check`.

## 12. Verification

- [x] 12.1 Run `npm run typecheck`, `npm run lint`, `npm run docs:check`, `npm run check:phases`, `npm test`, and `npm run build`; record every exit status.
- [x] 12.2 Run `npm run release:check` with registry access disabled (`npm_config_offline=true` or an equivalent local check) and record 22/22.
- [x] 12.3 Run `npm run verify` end to end and record the final test and release-check counts.
- [x] 12.4 Run the adversarial deploy battery from the review against the built classifier and record that every bypass now resolves to deploy and every preserved read does not.
- [x] 12.5 Run `openspec validate plugin-readiness-remediation` and confirm the change is valid before review.

## Workflow follow-up

- Archive this change only after the project's review requirements are satisfied.
- The `1.0.0` version bump, tag, and publish remain a separate release step; this change leaves the version at `0.1.0`.
