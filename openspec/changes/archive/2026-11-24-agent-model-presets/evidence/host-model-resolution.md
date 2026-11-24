# Evidence: host model resolution (OpenCode v2.3.0)

Date: 2026-11-24. Host: `opencode v2.3.0`. Method: throwaway fixtures under
`/tmp/opencode/hf-preset-check*`, inspected with `opencode debug agents`
(no model calls). All fixtures declared `opencode-go/*` models.

## Results

| # | Fixture | Observed model | Conclusion |
|---|---|---|---|
| 1 | file `model: deepseek-v4.1-flash#high` + root config `agents.probe.model: qwen4-max` | `deepseek-v4.1-flash#high` | File frontmatter wins over config |
| 2 | same, config in `.opencode/opencode.json` | file model | Nested config also loses to the file |
| 3 | file `model: glm-5.3#low` + legacy singular `agent.probe.model: qwen4-max` | `glm-5.3#low` | Singular key also loses to the file |
| 4 | file with **no** `model` + root config `agents.probe2.model: qwen4-max` | `qwen4-max` | Config fills an unset model |
| 5 | config-only agent (no file) | config model | Config-only agents work |
| 6 | root `config.json` + root `opencode.json`, no file | `opencode.json` only; `config.json` agent missing | `config.json` is not a v2 config file |
| 7 | `.opencode/config.json` only | agent missing | Not read |
| 8 | `.opencode/opencode.jsonc` only | config model | Nested jsonc is read |
| 9 | config in root `opencode.json` + `.opencode/opencode.json` | nested value | Nested config wins over root |
| 10 | same agent id in global agent file and project agent file | project file | Project file wins over global |
| 11 | frontmatter `model: provider/id#variant` | `{id, providerID, variant}` | `#variant` syntax is parsed correctly |
| 12 | repo's installed v1 agents (`temperature`, `permission` map) | all 16 listed, no load error | Legacy frontmatter does not block v2 loading |

## Conclusions that affect the plan

1. **A baked frontmatter `model` cannot be overridden by `opencode.json`.**
   The file wins whether the config is root, nested, plural `agents`, or legacy
   singular `agent`. This invalidates design D5 and the spec requirement
   "Override wins over preset" as written.
2. `#variant` in frontmatter works; design D4's serialization is safe.
3. Config-vs-config order is root `opencode.json` < `.opencode/opencode.json[c]`.
   Agent-file definitions load after config, so a file always has the last word.
4. Only `opencode.json[c]` and `.opencode/opencode.json[c]` are read by v2.
   `config.json` and `.opencode/config.json` are not.
5. Project agent files shadow global agent files with the same id.

## Open decision

## Finished-installer verification

The built CLI (`node dist/cli.js install --target /tmp/opencode/hf-e2e --preset opencode-go`)
was installed into a throwaway project and inspected with the host:

| Check | Observed |
|---|---|
| Config entries | 16 `agents.<name>.model` values written to `opencode.json` |
| Agent files | no `model` field (`grep -c '^model:'` = 0) |
| Host resolution | `build-engineer` → `opencode-go/deepseek-v4.1-flash#high`, `docs-librarian` → `minimax-m3.1-flash#low`, `security-auditor` → `deepseek-v4-pro#max` |
| User override | `build-engineer` changed to `opencode-go/kimi-k3.1-pro`, then `--preset free`: value preserved; `docs-librarian` updated to `hy4-flash-free#none` |
| Doctor | `build-engineer` reported `override`, `docs-librarian` reported `preset` |
| `none` preset | owned `docs-librarian` value removed, user `build-engineer` value kept |

The revision works because the model lives in the host configuration and the
agent files stay model-free; the ownership record distinguishes HyperFlow's
values from user overrides.
