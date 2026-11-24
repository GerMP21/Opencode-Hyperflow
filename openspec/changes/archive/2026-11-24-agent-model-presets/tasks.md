# Tasks

## 1. Verify host behavior (blocking)

- [x] 1.1 Build a throwaway fixture with an installed agent file and a config entry `agents.<name>.model`; run the host and confirm which model is effective. If the config entry does not win, stop and re-plan (see design D5). Record the observed result as an evidence note in this change.
- [x] 1.2 In the same fixture, set `model: <provider>/<id>#<variant>` in agent frontmatter and confirm the variant is applied; record the observed syntax or the failure.
- [x] 1.3 Install one agent globally and one with the same name in a project; confirm which file the host resolves. Record the result, since it decides how the docs describe global vs project installs.
- [x] 1.4 Confirm the project's agent files still load with their current `permission`/`temperature` frontmatter under the targeted host; record any warning that the new `model` field adds.

## 2. Preset catalog and loader

- [x] 2.1 Add the preset schema (name, description, per-agent `model` plus optional separate `variant`) with strict validation; unit tests cover a valid preset, an unknown key, and a missing model.
- [x] 2.2 Author `opencode-go.json`, `openai.json`, `free.json`, and `none.json`, each covering all 16 installed agents where applicable; verify a coverage test passes and that `none` declares no models.
- [x] 2.3 Implement preset loading: default to `opencode-go`, reject an unknown name with the catalog listed, and reject a preset that misses or adds an agent. Unit tests cover each rejection.
- [x] 2.4 Document the preset catalog and the `opencode-go` role-to-model mapping in the install documentation; verify the documented command matches the CLI flag added in group 5.

## 3. Marker and model-free agents

- [x] 3.1 Remove model injection from `renderTemplateAssets` so installed agents are written without a model; test that a rendered agent contains no `model` field and equals its source plus the marker.
- [x] 3.2 Add a content digest to the managed marker, digesting the file with the marker line removed; unit tests prove the digest is stable across repeated renders and changes on any content edit.
- [x] 3.3 Bump `TEMPLATE_VERSION` for the new marker shape; verify a v1 managed file is classified as managed-older by the existing version check.
- [x] 3.4 Update `docs/agents.md`: models are assigned through the host configuration, not the agent frontmatter; verify the documented shape matches an installed agent and the config entry.
- [x] 3.5 Add a regression test asserting no packaged agent source and no installed agent file declares a model.

## 4. Config merge and ownership

- [x] 4.1 Add comment-preserving config-merge support to read `agents.<name>.model` and to set or remove it, creating the `agents` object when absent; table-driven tests cover set, update, remove, missing `agents`, multiline formatting, and comment preservation.
- [x] 4.2 Add the ownership record `.hyperflow/agent-models.json` with read/write helpers and the design's merge rules (absent, owned, user override, first run, `none`); unit tests cover every row of the table.
- [x] 4.3 Wire preset application into `installHyperflow`: write config models, update owned values, preserve overrides, and remove owned values for `none`; integration test asserts the config text and the record after each path.
- [x] 4.4 Make uninstall remove owned model values and the ownership record while leaving user overrides; test both an owned and an overridden value.
- [x] 4.5 Document where models are written, how to override one agent, and what survives an upgrade; verify the documented commands match the tested behavior.

## 5. CLI surface

- [x] 5.1 Add `preset` to `VALUE_OPTIONS`, the help text, and `InstallHyperflowOptions`; parser tests cover `--preset name`, `--preset=name`, a missing value, and an unknown option.
- [x] 5.2 Wire the resolved preset through `installHyperflow` and the dry-run output; verify dry-run reports the preset and per-agent model and writes nothing.
- [x] 5.3 Make an unknown preset exit non-zero before any write; integration test asserts exit code, message, and an unchanged tree.
- [x] 5.4 Update `--help` and the README install examples with the preset flag; verify `--help` lists it and the example command is copy-pasteable.

## 6. Doctor reporting

- [x] 6.1 Read each agent's config model and the ownership record to compute effective model and source (`preset | override | inherit`); unit tests cover all three sources.
- [x] 6.2 Flag `edited-managed` when the installed marker digest no longer matches the file content; unit test covers the flag and its absence.
- [x] 6.3 Render the report in text and JSON; verify a fixture project shows model, source, and edited status.
- [x] 6.4 Document the doctor model report and its statuses; verify the documented sample matches the fixture output.

## 7. Integration and verification

- [x] 7.1 End-to-end matrix: fresh install for each preset, idempotent reinstall, preset switch, user override preservation, `none`, and an edited agent file; assert the resulting config, marker, and install actions.
- [x] 7.2 Run the repository's test, lint, and typecheck commands and record the exact commands and exit statuses.
- [x] 7.3 Re-run the host-behavior checks from group 1 against the finished installer and attach the evidence note.

## Workflow follow-up

- Archive the change after review requirements are satisfied.
- Verify the archived specs and that no capability path collides with `v1-parity-opencode-2`.
