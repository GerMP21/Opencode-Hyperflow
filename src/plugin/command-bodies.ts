import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { CommandOutcome } from "./command-registry.js";

/**
 * Packaged command prompt bodies.
 *
 * Each `/hf-*` command has a prompt body under `assets/opencode/commands/`,
 * shipped inside the package and never copied into a project. The command
 * registry runs the deterministic preflight and module first; only when that
 * succeeds does the plugin switch the session to the body's agent and send the
 * body, so the model starts from a state the code has already checked.
 */

export interface CommandBody {
  /** The command name, e.g. `hf-bugfix`. */
  readonly name: string;
  /** The agent the body declares, or null when it declares none. */
  readonly agent: string | null;
  readonly description: string | null;
  /** The prompt text without its frontmatter. */
  readonly body: string;
}

/** The session operations the dispatcher needs; a subset of the host's session domain. */
export interface CommandSession {
  switchAgent(input: { sessionID: string; agent: string }): Promise<void>;
  prompt(input: { sessionID: string; text: string }): Promise<unknown>;
}

/** Bound on the deterministic result echoed into the prompt, so a large artifact never floods the context. */
export const COMMAND_RESULT_LIMIT = 4000;

/** The packaged command-body directory, resolved relative to this module (src/ in tests, dist/ when published). */
export function packagedCommandsDirectory(): string {
  return fileURLToPath(new URL("../assets/opencode/commands/", import.meta.url));
}

export async function loadCommandBodies(directory: string = packagedCommandsDirectory()): Promise<Map<string, CommandBody>> {
  const entries = await readdir(directory);
  const bodies = new Map<string, CommandBody>();
  for (const entry of entries.filter((name) => name.endsWith(".md")).sort()) {
    const name = entry.slice(0, -3);
    bodies.set(name, parseCommandBody(name, await readFile(join(directory, entry), "utf8")));
  }
  return bodies;
}

export function parseCommandBody(name: string, source: string): CommandBody {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  const frontmatter = match?.[1] ?? "";
  const body = (match === null ? source : source.slice(match[0].length)).replace(/^<!-- hyperflow-managed[^>]*-->\r?\n/, "").trim();
  return { name, agent: field(frontmatter, "agent"), description: field(frontmatter, "description"), body };
}

/** The text sent to the model: the packaged body, the user's arguments, and the bounded deterministic result. */
export function renderCommandPrompt(body: CommandBody, outcome: CommandOutcome, userText: string): string {
  const serialized = JSON.stringify(outcome.result, null, 2) ?? "null";
  const result = serialized.length > COMMAND_RESULT_LIMIT
    ? `${serialized.slice(0, COMMAND_RESULT_LIMIT)}\n… (truncated; read the artifacts under .hyperflow/ for the full result)`
    : serialized;
  return [
    body.body,
    "",
    "## Arguments",
    "",
    userText.trim() === "" ? "(none)" : userText.trim(),
    "",
    `## Result of /${body.name} (already executed by HyperFlow)`,
    "",
    "```json",
    result,
    "```",
    ""
  ].join("\n");
}

/**
 * Hands a successful command to the model: switch to the body's agent, then
 * send the body. Returns false when the command has no packaged body.
 */
export async function dispatchCommandBody(session: CommandSession, bodies: ReadonlyMap<string, CommandBody>, outcome: CommandOutcome, invocation: { sessionID: string; text: string }): Promise<boolean> {
  const body = bodies.get(outcome.command);
  if (body === undefined) return false;
  if (body.agent !== null) await session.switchAgent({ sessionID: invocation.sessionID, agent: body.agent });
  await session.prompt({ sessionID: invocation.sessionID, text: renderCommandPrompt(body, outcome, invocation.text) });
  return true;
}

function field(frontmatter: string, key: string): string | null {
  const line = new RegExp(`^${key}:\\s*(.+)$`, "m").exec(frontmatter);
  const value = line?.[1]?.trim().replace(/^["']|["']$/g, "") ?? "";
  return value === "" ? null : value;
}
