import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { parseAgentPermissions, validateAgentPosture } from "../../src/installer/agent-posture.js";

const file = (permission: string): { path: string; content: string } => ({
  path: "agent.md",
  content: `---\nname: agent\ndescription: An agent.\nmode: subagent\npermission:\n${permission}\nversion: 1.0.0\nstatus: released\n---\n\nBody.\n`
});

const raw = (permission: string): { path: string; content: string } => ({
  path: "agent.md",
  content: `---\nname: agent\ndescription: An agent.\nmode: subagent\n${permission}\nversion: 1.0.0\nstatus: released\n---\n\nBody.\n`
});

describe("agent permission posture", () => {
  it("parses the edit and bash entries", () => {
    expect(parseAgentPermissions(file("  edit: ask\n  bash:\n    \"*\": ask\n    \"git status\": allow").content)).toEqual({
      edit: "ask",
      bash: { "*": "ask", "git status": "allow" }
    });
  });

  it("accepts ask and deny, including a narrowed bash map", () => {
    expect(validateAgentPosture([file("  edit: ask\n  bash: ask")])).toEqual([]);
    expect(validateAgentPosture([file("  edit: deny\n  bash: ask")])).toEqual([]);
    expect(validateAgentPosture([file("  edit: ask\n  bash:\n    \"*\": ask\n    \"git log\": deny")])).toEqual([]);
  });

  it("rejects edit: allow", () => {
    expect(validateAgentPosture([file("  edit: allow\n  bash: ask")])).toEqual([
      { file: "agent.md", key: "edit", value: "allow" }
    ]);
  });

  it("rejects bash: allow", () => {
    expect(validateAgentPosture([file("  edit: ask\n  bash: allow")])).toEqual([
      { file: "agent.md", key: "bash", value: "allow" }
    ]);
  });

  it("rejects a wildcard allow inside a bash map", () => {
    expect(validateAgentPosture([file("  edit: ask\n  bash:\n    \"*\": allow")])).toEqual([
      { file: "agent.md", key: "bash", value: "*" }
    ]);
  });

  it("rejects a specific allow inside a bash map", () => {
    expect(validateAgentPosture([file("  edit: ask\n  bash:\n    \"*\": ask\n    \"git status\": allow")])).toEqual([
      { file: "agent.md", key: "bash", value: "git status" }
    ]);
  });

  it("rejects a flow-style permission map", () => {
    const violations = validateAgentPosture([raw("permission: { edit: allow }")]);
    expect(violations).toEqual([{ file: "agent.md", key: "edit", value: "allow" }]);
  });

  it("rejects a block map at an indentation other than two spaces", () => {
    const violations = validateAgentPosture([raw("permission:\n    edit: allow\n    bash: ask")]);
    expect(violations).toEqual([{ file: "agent.md", key: "edit", value: "allow" }]);
  });

  it("strips a trailing comment before deciding", () => {
    const violations = validateAgentPosture([file("  edit: allow # temporary\n  bash: \"ask\" # note")]);
    expect(violations).toEqual([{ file: "agent.md", key: "edit", value: "allow" }]);
  });

  it("fails closed on a declaration it cannot interpret", () => {
    const violations = validateAgentPosture([raw("permission: [edit, allow]")]);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.reason).toContain("not a block or flow map");
  });

  it("passes every shipped agent", async () => {
    const directory = join(process.cwd(), "src", "assets", "opencode", "agents");
    const files = (await readdir(directory)).filter((entry) => entry.endsWith(".md"));
    const assets = await Promise.all(
      files.map(async (entry) => ({ path: entry, content: await readFile(join(directory, entry), "utf8") }))
    );

    expect(files).toHaveLength(16);
    expect(validateAgentPosture(assets)).toEqual([]);
  });
});
