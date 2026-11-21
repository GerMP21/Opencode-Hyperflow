> **Historical note.** Written during the May 2026 work session and superseded by
> [`openspec/changes/v1-parity-opencode-2/`](../openspec/changes/v1-parity-opencode-2/proposal.md).
# Task 1 findings

- 2026-05-17: PRD requires project-local `.opencode/` installation with commands, agents, skills, tools, and plugins. Commands are `hf-*.md`, agents are markdown files, skills are `<name>/SKILL.md`, tools are `hf_*.ts`, plugins are `hyperflow-*.ts`.
- 2026-05-17: OpenCode docs/schema target is `opencode-ai@1.15.3` and `@opencode-ai/plugin@1.15.3`. Public docs last fetched with pages updated 2026-05-16.
- 2026-05-17: Commands/agents/skills have documented markdown/frontmatter contracts. Tools/plugins use JS/TS modules and `@opencode-ai/plugin` `tool()` helper.
- 2026-05-17: Unknown plugin hook payloads and SDK client methods are blocked until verified; scaffold only documented hooks/tool registration and do not mock private APIs as production behavior.
- 2026-05-17: No OpenCode MCP resource was available through `skill_mcp`; only Playwright MCP was loaded, so external MCP addon specs could not be queried in this environment.
