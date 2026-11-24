# Tasks

## 1. Verify host behavior (blocking)

- [ ] 1.1 Build a throwaway fixture with an installed agent file and a config entry `agents.<name>.model`; run the host and confirm which model is effective. If the config entry does not win, stop and re-plan (see design D5). Record the observed result as an evidence note in this change.
- [ ] 1.2 In the same fixture, set `model: <provider>/<id>#<variant>` in agent frontmatter and confirm the variant is applied; record the observed syntax or the failure.
- [ ] 1.3 Install one agent globally and one with the same name in a project; confirm which file the host resolves. Record the result, since it decides how the docs describe global vs project installs.
- [ ] 1.4 Confirm the project's agent files still load with their current `permission`/`temperature` frontmatter under the targeted host; record any warning that the new `model` field adds.

## 2. Preset catalog and loader

- [ ] 2.1 Add the preset schema (name, description, per-agent `model` plus optional separate `variant`) with strict validation; unit tests cover a valid preset, an unknown key, and a missing model.
- [ ] 2.2 Author `opencode-go.json` covering all 16 installed agents, `free.json`, and `none.json`; verify a coverage test passes and that `none` declares no models.
- [ ] 2.3 Implement preset loading: default to `opencode-go`, reject an unknown name with the catalog listed, and reject a preset that misses or adds an agent. Unit tests cover each rejection.
- [ ] 2.4 Document the preset catalog and the `opencode-go` role-to-model mapping in the install documentation; verify the documented command matches the CLI flag added in group 5.

## 3. Render-time injection and marker

- [ ] 3.1 Extend `renderTemplateAssets` to compose `model#variant` and inject it into each agent's frontmatter; unit tests cover model-only, model+variant, and the `none` preset.
- [ ] 3.2 Add `preset` and a content digest to the managed marker, digesting the file with the marker line removed; unit tests prove the digest is stable across repeated renders and changes on any content edit.
- [ ] 3.3 Bump `TEMPLATE_VERSION` for the new agent content and marker shape; verify a v1 managed file is classified as managed-older by the existing version check.
- [ ] 3.4 Update the frontmatter contract in `docs/agents.md` with `model` and `variant`; verify the documented shape matches a rendered agent file.
- [ ] 3.5 Add a regression test asserting no source asset under `src/assets/opencode/agents/` declares a model.

## 4. Conflict policy and edit preservation

- [ ] 4.1 Extend conflict classification to read `preset` and the digest and distinguish intact-managed, edited-managed, unmanaged, and digestless-v1 files. Table-driven unit tests cover every branch, including `--force`.
- [ ] 4.2 Implement staging: an edited managed file is kept and the incoming content is written as `<file>.new`; report both paths in the install result and text output.
- [ ] 4.3 Make preset switching rewrite managed files with a backup, and keep re-applying the same preset a no-op; integration test asserts file bytes and reported actions for both cases.
- [ ] 4.4 Document edit-preservation and the `.new`/`--force` flow in the install documentation; verify the documented commands match the tested behavior.

## 5. CLI surface

- [ ] 5.1 Add `preset` to `VALUE_OPTIONS`, the help text, and `InstallHyperflowOptions`; parser tests cover `--preset name`, `--preset=name`, a missing value, and an unknown option.
- [ ] 5.2 Wire the resolved preset through `installHyperflow` and the dry-run output; verify dry-run reports the preset and per-agent model and writes nothing.
- [ ] 5.3 Make an unknown preset exit non-zero before any write; integration test asserts exit code, message, and an unchanged tree.
- [ ] 5.4 Update `--help` and the README install examples with the preset flag; verify `--help` lists it and the example command is copy-pasteable.

## 6. Doctor reporting

- [ ] 6.1 Read each installed agent's frontmatter, marker, and the host config override to compute effective model and source (`preset | override | inherit`); unit tests cover all three sources.
- [ ] 6.2 Flag `edited-managed` when the installed digest no longer matches and no override explains it; unit test covers the flag and its absence.
- [ ] 6.3 Render the report in text and JSON; verify a fixture project shows model, source, and drift status.
- [ ] 6.4 Document the doctor model report and its statuses; verify the documented sample matches the fixture output.

## 7. Integration and verification

- [ ] 7.1 End-to-end matrix: fresh install for each preset, idempotent reinstall, preset switch, edited-file preservation, config override, and `none`; assert the resulting frontmatter and install actions.
- [ ] 7.2 Run the repository's test, lint, and typecheck commands and record the exact commands and exit statuses.
- [ ] 7.3 Re-run the host-behavior checks from group 1 against the finished installer and attach the evidence note.

## Workflow follow-up

- Archive the change after review requirements are satisfied.
- Verify the archived specs and that no capability path collides with `v1-parity-opencode-2`.
