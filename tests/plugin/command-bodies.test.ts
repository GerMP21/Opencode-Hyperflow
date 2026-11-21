import { access } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { COMMAND_RESULT_LIMIT, dispatchCommandBody, loadCommandBodies, parseCommandBody, renderCommandPrompt } from "../../src/plugin/command-bodies.js";
import { buildCommandRegistry, type CommandOutcome } from "../../src/plugin/command-registry.js";

const agentsDirectory = join(process.cwd(), "src", "assets", "opencode", "agents");

describe("packaged command bodies (2.4)", () => {
  it("packages a prompt body for every registered command, each naming an agent that ships", async () => {
    const bodies = await loadCommandBodies();
    const commands = buildCommandRegistry().map((entry) => entry.name).sort();

    expect([...bodies.keys()].sort()).toEqual(commands);
    for (const body of bodies.values()) {
      expect(body.body.length, body.name).toBeGreaterThan(0);
      expect(body.body.startsWith("---"), body.name).toBe(false);
      expect(body.agent, body.name).not.toBeNull();
      await expect(access(join(agentsDirectory, `${String(body.agent)}.md`)), body.name).resolves.toBeUndefined();
    }
  });

  it("strips frontmatter and the managed marker from a body", () => {
    const body = parseCommandBody("hf-x", "---\ndescription: X\nagent: build-engineer\n---\n<!-- hyperflow-managed version=1 -->\nDo the thing.\n");

    expect(body).toEqual({ name: "hf-x", agent: "build-engineer", description: "X", body: "Do the thing." });
  });

  it("renders the body, the arguments and a bounded deterministic result", () => {
    const body = parseCommandBody("hf-x", "---\nagent: build-engineer\n---\nDo the thing.\n");
    const outcome: CommandOutcome = { ok: true, command: "hf-x", blockers: [], ran: true, result: { payload: "y".repeat(COMMAND_RESULT_LIMIT * 2) } };

    const text = renderCommandPrompt(body, outcome, "  TASK-0001  ");

    expect(text.startsWith("Do the thing.")).toBe(true);
    expect(text).toContain("## Arguments\n\nTASK-0001");
    expect(text).toContain("(truncated;");
    expect(text.length).toBeLessThan(COMMAND_RESULT_LIMIT + 500);
  });

  it("switches to the body's agent before sending the body, and does nothing for an unknown command", async () => {
    const calls: string[] = [];
    const session = {
      switchAgent: async (input: { sessionID: string; agent: string }) => { calls.push(`agent:${input.sessionID}:${input.agent}`); },
      prompt: async (input: { sessionID: string; text: string }) => { calls.push(`prompt:${input.sessionID}:${input.text.split("\n")[0] ?? ""}`); }
    };
    const bodies = new Map([["hf-x", parseCommandBody("hf-x", "---\nagent: build-engineer\n---\nDo the thing.\n")]]);
    const outcome = (command: string): CommandOutcome => ({ ok: true, command, blockers: [], ran: true, result: null });

    await expect(dispatchCommandBody(session, bodies, outcome("hf-x"), { sessionID: "s1", text: "" })).resolves.toBe(true);
    await expect(dispatchCommandBody(session, bodies, outcome("hf-unknown"), { sessionID: "s1", text: "" })).resolves.toBe(false);

    expect(calls).toEqual(["agent:s1:build-engineer", "prompt:s1:Do the thing."]);
  });
});
