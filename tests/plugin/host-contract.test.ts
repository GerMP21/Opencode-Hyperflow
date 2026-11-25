import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { Plugin as PluginModule } from "@opencode/plugin";

import HyperFlowDefault, { HyperFlowPlugin } from "../../src/index.js";
import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState } from "../../src/core/schemas/index.js";
import { buildCommandRegistry } from "../../src/plugin/command-registry.js";
import { buildToolRegistry, TOOL_NAMESPACE } from "../../src/plugin/tool-registry.js";

/**
 * The headless half of task 1.4: drive the real exported plugin against a
 * fake host context that mirrors the `@opencode/plugin` 2.x registration
 * surface, and assert what the host would actually receive.
 *
 * The live half — a scratch project on OpenCode 2 loading the plugin and
 * listing its tools — is covered by the host-run spike lane, not here.
 */

const tempRoots: string[] = [];

afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-host-contract-"));
  tempRoots.push(root);
  await mkdir(join(root, ".hyperflow"), { recursive: true });
  return root;
}

interface Registration {
  disposed: boolean;
  dispose: () => Promise<void>;
}

function registration(): Registration {
  const value: Registration = {
    disposed: false,
    dispose: async () => {
      value.disposed = true;
    },
  };
  return value;
}

interface FakeTool {
  name: string;
  description?: string;
  input?: unknown;
  execute?: unknown;
}

interface FakeSkill {
  id: string;
  name: string;
  description: string;
  path?: string;
  content?: string;
}

/** The host context shape, so the fake is checked against the real surface. */
type HostContext = Parameters<PluginModule.Plugin["setup"]>[0];

interface FakeCommand {
  name: string;
  description?: string;
  execute: unknown;
}

interface FakeHost {
  context: HostContext;
  namespaces: Array<{ name: string; description?: string }>;
  tools: FakeTool[];
  skills: FakeSkill[];
  commands: FakeCommand[];
  registrations: Registration[];
  hooks: string[];
  switched: Array<{ sessionID: string; agent: string }>;
  prompts: Array<{ sessionID: string; text: string }>;
  created: Array<{ title?: string; agent?: string }>;
}

function fakeHost(directory: string): FakeHost {
  const namespaces: FakeHost["namespaces"] = [];
  const tools: FakeTool[] = [];
  const skills: FakeSkill[] = [];
  const commands: FakeCommand[] = [];
  const registrations: Registration[] = [];
  const hooks: string[] = [];
  const switched: Array<{ sessionID: string; agent: string }> = [];
  const prompts: Array<{ sessionID: string; text: string }> = [];
  const created: Array<{ title?: string; agent?: string }> = [];

  const register = (): Registration => {
    const value = registration();
    registrations.push(value);
    return value;
  };

  const toolEditor = {
    list: () => tools,
    get: (id: string) => tools.find((tool) => tool.name === id),
    namespace: (namespace: { name: string; description?: string }) => {
      namespaces.push(namespace);
    },
    add: (tool: FakeTool) => {
      tools.push(tool);
    },
    update: () => undefined,
    remove: () => undefined,
  };

  const skillEditor = {
    list: () => skills,
    get: (id: string) => skills.find((skill) => skill.id === id),
    add: (skill: FakeSkill) => {
      skills.push(skill);
    },
    update: () => undefined,
    remove: () => undefined,
  };

  const commandEditor = {
    add: (command: FakeCommand) => {
      commands.push(command);
    },
  };

  const context = {
    location: { directory },
    tool: {
      transform: async (callback: (editor: typeof toolEditor) => void) => {
        callback(toolEditor);
        return register();
      },
      hook: async (name: string) => {
        hooks.push(`tool.${name}`);
        return register();
      },
    },
    command: {
      transform: async (callback: (editor: typeof commandEditor) => void) => {
        callback(commandEditor);
        return register();
      },
    },
    skill: {
      transform: async (callback: (editor: typeof skillEditor) => void) => {
        callback(skillEditor);
        return register();
      },
    },
    mcp: {
      list: async () => ({ data: [] })
    },
    session: {
      hook: async (name: string) => {
        hooks.push(`session.${name}`);
        return register();
      },
      create: async (input: { title?: string; agent?: string }) => {
        created.push(input);
        return { id: `ses-${String(created.length)}` };
      },
      prompt: async (input: { sessionID: string; text: string }) => {
        prompts.push(input);
        return undefined;
      },
      wait: async () => undefined,
      switchAgent: async (input: { sessionID: string; agent: string }) => {
        switched.push(input);
        return undefined;
      },
    },
  };

  // Only the domains HyperFlow reads are implemented. The cast is the boundary
  // between those six domains and the host's full context; a signature change
  // in any of them still fails this file at compile time.
  return { context: context as unknown as HostContext, namespaces, tools, skills, commands, registrations, hooks, switched, prompts, created };
}

describe("plugin host contract", () => {
  it("exports one plugin definition as both the named and default export", () => {
    expect(HyperFlowDefault).toBe(HyperFlowPlugin);
    expect(HyperFlowPlugin.id).toBe("hyperflow");
    expect(typeof HyperFlowPlugin.setup).toBe("function");
  });

  it("registers exactly the tool registry under the one namespace", async () => {
    const root = await project();
    const host = fakeHost(root);
    const registry = buildToolRegistry();

    const cleanup = await HyperFlowPlugin.setup(host.context);

    expect(host.namespaces).toHaveLength(1);
    expect(host.namespaces[0]?.name).toBe(TOOL_NAMESPACE);
    expect(host.tools.map((tool) => tool.name)).toEqual(registry.map((tool) => tool.name));
    expect(host.tools).toHaveLength(43);

    if (typeof cleanup === "function") await cleanup();
  });

  it("registers the packaged commands and skills, not project files", async () => {
    const root = await project();
    const host = fakeHost(root);
    const commands = buildCommandRegistry();

    const cleanup = await HyperFlowPlugin.setup(host.context);

    expect(host.commands.map((command) => command.name)).toEqual(commands.map((command) => command.name));
    expect(host.commands).toHaveLength(21);
    expect(host.skills).toHaveLength(37);
    expect(host.skills.every((skill) => typeof skill.path === "string" && skill.path !== "" && typeof skill.content === "string")).toBe(true);
    expect(host.hooks).toEqual(expect.arrayContaining(["session.context", "tool.execute.before"]));

    if (typeof cleanup === "function") await cleanup();
  });

  it("switches to the command's owning agent before sending the body", async () => {
    const root = await project();
    await new ArtifactRepository(root).writeState(createInitialState("host-contract", "2026-01-01T00:00:00.000Z"));
    const host = fakeHost(root);
    const cleanup = await HyperFlowPlugin.setup(host.context);
    const status = host.commands.find((command) => command.name === "hf-status");
    if (status === undefined) throw new Error("hf-status was not registered");

    await (status.execute as (input: unknown) => Promise<void>)({ sessionID: "ses-1", prompt: { text: "" } });

    expect(host.switched).toContainEqual({ sessionID: "ses-1", agent: "hyper-conductor" });
    expect(host.prompts).toHaveLength(1);
    expect(host.prompts[0]?.text).toContain("Report the current HyperFlow workflow status");

    if (typeof cleanup === "function") await cleanup();
  });

  it("disposes every registration on teardown", async () => {
    const root = await project();
    const host = fakeHost(root);

    const cleanup = await HyperFlowPlugin.setup(host.context);
    expect(host.registrations).toHaveLength(5);
    expect(host.registrations.every((entry) => !entry.disposed)).toBe(true);

    if (typeof cleanup !== "function") throw new Error("setup returned no teardown");
    await cleanup();

    expect(host.registrations.every((entry) => entry.disposed)).toBe(true);
  });

  it("writes nothing into the project while registering", async () => {
    const root = await project();
    const before = await snapshot(root);
    const host = fakeHost(root);

    const cleanup = await HyperFlowPlugin.setup(host.context);
    if (typeof cleanup === "function") await cleanup();

    expect(await snapshot(root)).toEqual(before);
  });
});

async function snapshot(root: string): Promise<Record<string, string>> {
  const { readdir, readFile } = await import("node:fs/promises");
  const walk = async (directory: string): Promise<string[]> => {
    const entries = await readdir(directory, { withFileTypes: true });
    const nested = await Promise.all(entries.map(async (entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? walk(path) : [path];
    }));
    return nested.flat();
  };
  const files = await walk(root);
  const values = await Promise.all(files.map(async (path) => [path.slice(root.length + 1), await readFile(path, "utf8")] as const));
  return Object.fromEntries(values.sort(([left], [right]) => left.localeCompare(right)));
}
