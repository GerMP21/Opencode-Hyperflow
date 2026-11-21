import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { HyperFlowPlugin } from "../../src/plugin/define.js";
import { createRuntime } from "../../src/plugin/runtime.js";

/**
 * Plugin load and teardown against a recording host (tasks 1.2 and 3.7).
 *
 * The fake host implements only what `setup` touches. Every registration it
 * hands out is tracked as live until disposed, so a test can assert both that
 * teardown releases everything and that a reload does not double-register.
 */

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-plugin-lifecycle-"));
  roots.push(root);
  return root;
}

interface RecordingHost {
  context: unknown;
  /** Registrations not yet disposed, by kind ("tool.transform", "session.hook:context", ...). */
  live: Map<string, number>;
  /** Names added through each editor during the latest transform of that kind. */
  added: Map<string, string[]>;
}

function recordingHost(directory: string): RecordingHost {
  const live = new Map<string, number>();
  const added = new Map<string, string[]>();
  const register = (kind: string) => {
    live.set(kind, (live.get(kind) ?? 0) + 1);
    let disposed = false;
    return {
      dispose: async () => {
        if (disposed) return;
        disposed = true;
        live.set(kind, (live.get(kind) ?? 0) - 1);
      }
    };
  };
  const transform = (kind: string) => async (callback: (editor: unknown) => void) => {
    const names: string[] = [];
    callback({
      namespace: () => undefined,
      add: (entry: { name: string }) => void names.push(entry.name)
    });
    added.set(kind, names);
    return register(kind);
  };
  const hook = (domain: string) => async (name: string) => register(`${domain}.hook:${name}`);

  return {
    live,
    added,
    context: {
      location: { directory },
      tool: { transform: transform("tool.transform"), hook: hook("tool") },
      command: { transform: transform("command.transform") },
      skill: { transform: transform("skill.transform") },
      session: { hook: hook("session") }
    }
  };
}

type Setup = (context: unknown) => Promise<() => Promise<void>>;
const setup = (HyperFlowPlugin as unknown as { setup: Setup }).setup;

async function snapshot(root: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  const walk = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await walk(path);
      else files[relative(root, path)] = await readFile(path, "utf8");
    }
  };
  await walk(root);
  return files;
}

describe("plugin runtime (1.2)", () => {
  it("resolves the project root from the host location", () => {
    const runtime = createRuntime("/work/project/../project");
    expect(runtime.root).toBe(resolve("/work/project"));
    expect(runtime.resolveRoot()).toBe(resolve("/work/project"));
    expect(runtime.resolveRoot(null)).toBe(resolve("/work/project"));
    expect(runtime.resolveRoot("  ")).toBe(resolve("/work/project"));
  });

  it("prefers an explicit target over the host location", () => {
    const runtime = createRuntime("/work/project");
    expect(runtime.resolveRoot("/elsewhere/app")).toBe(resolve("/elsewhere/app"));
    expect(runtime.repository("/elsewhere/app").hyperflowDir).toBe(join(resolve("/elsewhere/app"), ".hyperflow"));
    expect(runtime.repository().hyperflowDir).toBe(join(resolve("/work/project"), ".hyperflow"));
  });
});

describe("plugin load and teardown (3.7)", () => {
  it("releases every registration on teardown", async () => {
    const root = await tempRoot();
    const host = recordingHost(root);

    const teardown = await setup(host.context);
    expect([...host.live.keys()].sort()).toEqual([
      "command.transform",
      "session.hook:context",
      "skill.transform",
      "tool.hook:execute.before",
      "tool.transform"
    ]);
    expect([...host.live.values()].every((count) => count === 1)).toBe(true);
    expect(host.added.get("tool.transform")?.length).toBe(42);
    expect(host.added.get("command.transform")?.length).toBe(21);
    // The project has no .opencode/skills directory: skills come from the package (3.5).
    expect(host.added.get("skill.transform")?.length).toBe(37);
    expect(host.added.get("skill.transform")).toContain("tdd-red-green-refactor");

    await teardown();
    expect([...host.live.values()].every((count) => count === 0)).toBe(true);
  });

  it("registers each hook exactly once across a reload and modifies no project file", async () => {
    const root = await tempRoot();
    await writeFile(join(root, "package.json"), JSON.stringify({ name: "reload" }), "utf8");
    const before = await snapshot(root);
    const host = recordingHost(root);

    const first = await setup(host.context);
    await first();
    const second = await setup(host.context);

    expect([...host.live.values()].every((count) => count === 1)).toBe(true);
    const tools = host.added.get("tool.transform") ?? [];
    expect(new Set(tools).size).toBe(tools.length);

    await second();
    expect([...host.live.values()].every((count) => count === 0)).toBe(true);
    expect(await snapshot(root)).toEqual(before);
  });
});
