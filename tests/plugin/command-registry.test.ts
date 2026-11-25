import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState, type Task, type WorkflowPhase } from "../../src/core/schemas/index.js";
import {
  buildCommandRegistry,
  buildCommandRegistryWithPrompts,
  commandModuleExports,
  findCommandEntry,
  hasExplicitFlag,
  explicitMode,
  implementationPrompt,
  packagedAgentsDirectory,
  packagedCommandsDirectory,
  parseLoopInvocation,
  parseParallel,
  renderCommandBlockers,
  runCommandEntry,
  type CommandEntry
} from "../../src/plugin/command-registry.js";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const EXPECTED = [
  "hf-ablate",
  "hf-bugfix",
  "hf-clarify",
  "hf-fuzz",
  "hf-handoff",
  "hf-implement",
  "hf-init",
  "hf-load-prd",
  "hf-loop",
  "hf-next",
  "hf-plan",
  "hf-refactor",
  "hf-replan",
  "hf-reset",
  "hf-review",
  "hf-ship",
  "hf-spec",
  "hf-status",
  "hf-tasks",
  "hf-testmap",
  "hf-verify"
];

async function project(phase: WorkflowPhase): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-command-registry-"));
  roots.push(root);
  const repository = new ArtifactRepository(root);
  const base = createInitialState("command-registry", "2026-01-01T00:00:00.000Z");
  await repository.writeState({ ...base, phase });
  return root;
}

async function projectWithSpec(phase: WorkflowPhase): Promise<string> {
  const root = await project(phase);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  if (state === null) throw new Error("missing state");
  await repository.writeState({ ...state, approvals: { ...state.approvals, specsApproved: true } });
  await repository.writeSpec({
    frontmatter: {
      id: "SPEC-0001",
      title: "Alpha",
      type: "feature",
      status: "confirmed",
      source: null,
      related_questions: [],
      related_decisions: [],
      acceptance_criteria: ["Alpha works."],
      edge_cases: []
    },
    body: "# Alpha\n"
  });
  return root;
}

describe("command registry", () => {
  const registry = buildCommandRegistry();

  it("exposes exactly the twenty-one documented commands", () => {
    expect(registry.map((entry) => entry.name).sort()).toEqual([...EXPECTED].sort());
  });

  it("has no duplicate command names", () => {
    const names = registry.map((entry) => entry.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("gives every command a description, a required phase and a real module export", () => {
    for (const entry of registry) {
      expect(entry.description.length, `${entry.name} description`).toBeGreaterThan(10);
      expect(entry.requiresPhase.length, `${entry.name} required phases`).toBeGreaterThan(0);
      expect(typeof commandModuleExports[entry.module], `${entry.name} module ${entry.module}`).toBe("function");
      expect(typeof entry.run, `${entry.name} runner`).toBe("function");
    }
  });

  it("maps each command to a distinct owning module", () => {
    const modules = registry.map((entry) => entry.module);
    expect(new Set(modules).size).toBe(registry.length);
  });

  it("refuses a preflight and leaves state.json byte-identical", async () => {
    const root = await project("SPEC_DRAFTED");
    const entry = findCommandEntry(registry, "hf-implement") as CommandEntry;
    const statePath = join(root, ".hyperflow", "state.json");
    const before = await readFile(statePath);

    const outcome = await runCommandEntry(entry, { root, prompt: "" });
    const after = await readFile(statePath);

    expect(outcome.ok).toBe(false);
    expect(outcome.ran).toBe(false);
    expect(outcome.blockers.map((blocker) => blocker.code)).toContain("PHASE_NOT_ALLOWED");
    expect(outcome.result).toBeNull();
    expect(before.equals(after)).toBe(true);
  });

  it("reports the same blocker set when the refused invocation is repeated", async () => {
    const root = await project("IMPLEMENTING");
    const entry = findCommandEntry(registry, "hf-ship") as CommandEntry;

    const first = await runCommandEntry(entry, { root, prompt: "" });
    const second = await runCommandEntry(entry, { root, prompt: "" });

    expect(first.ok).toBe(false);
    expect(second.ok).toBe(false);
    expect(second.blockers).toEqual(first.blockers);
  });
});

describe("loop mode parsing", () => {
  it("parses --serial with no cap", () => {
    const invocation = parseLoopInvocation("--serial");
    expect(invocation).toMatchObject({ serial: true, serialCap: null, serialCapError: null, parallel: null, unknownMode: null });
  });

  it.each(["--serial 3", "--serial=3"])("parses %s into a cap", (prompt) => {
    const invocation = parseLoopInvocation(prompt);
    expect(invocation.serial).toBe(true);
    expect(invocation.serialCap).toBe(3);
    expect(invocation.serialCapError).toBeNull();
  });

  it.each(["--serial 0", "--serial -2", "--serial 1.5", "--serial 3.0"])("rejects the cap in %s", (prompt) => {
    const invocation = parseLoopInvocation(prompt);
    expect(invocation.serial).toBe(true);
    expect(invocation.serialCap).toBeNull();
    expect(invocation.serialCapError).toContain("positive integer");
  });

  it("parses --parallel N unchanged", () => {
    expect(parseParallel("--parallel 4")).toBe(4);
    expect(parseParallel("run it")).toBeNull();
    expect(parseLoopInvocation("--parallel=4").parallel).toBe(4);
  });

  it("reports both flags when they are combined, so the command can refuse them", () => {
    const invocation = parseLoopInvocation("--serial 2 --parallel 3");
    expect(invocation.serial).toBe(true);
    expect(invocation.serialCap).toBe(2);
    expect(invocation.parallel).toBe(3);
  });

  it("reports --auto as an unknown mode instead of accepting it", () => {
    const invocation = parseLoopInvocation("--auto");
    expect(invocation.serial).toBe(false);
    expect(invocation.unknownMode).toBe("--auto");
  });
});

describe("scheduled worker prompt", () => {
  it("instructs completion, an operation-level approval request, and no self-approval", () => {
    const prompt = implementationPrompt({ id: "TASK-0001", title: "Implement", description: "Do it." });

    expect(prompt).toContain("hf_complete_task");
    expect(prompt).toContain("hf_request_approval");
    expect(prompt).toMatch(/kind and the exact resources/);
    expect(prompt).toContain("Do not call hf_resolve_approval");
    expect(prompt).toContain("approvals approve");
    expect(prompt).toContain("stop without performing the operation");
  });
});

describe("command agent routing", () => {
  it("attaches each command's packaged owning agent", async () => {
    const entries = await buildCommandRegistryWithPrompts();
    const agents = new Set(
      (await readdir(packagedAgentsDirectory()))
        .filter((file) => file.endsWith(".md"))
        .map((file) => file.replace(/\.md$/, ""))
    );

    for (const entry of entries) {
      expect(entry.agent, `${entry.name} has an agent`).toBeTruthy();
      expect(agents.has(entry.agent ?? ""), `${entry.name} agent is installed`).toBe(true);
    }
    expect(entries.find((entry) => entry.name === "hf-plan")?.agent).toBe("planning-master");
    expect(entries.find((entry) => entry.name === "hf-implement")?.agent).toBe("build-engineer");
    expect(entries.find((entry) => entry.name === "hf-loop")?.agent).toBe("hyper-conductor");
  });

  it("rejects a command whose declared agent is not installed", async () => {
    const parent = await mkdtemp(join(tmpdir(), "hyperflow-command-bodies-"));
    roots.push(parent);
    const directory = join(parent, "commands");
    await cp(packagedCommandsDirectory(), directory, { recursive: true });
    const plan = join(directory, "hf-plan.md");
    const content = await readFile(plan, "utf8");
    await writeFile(plan, content.replace(/^agent:\s*\S+$/m, "agent: ghost"), "utf8");

    await expect(buildCommandRegistryWithPrompts(directory)).rejects.toThrow(/ghost/);
  });

  it("creates a scheduled worker with the implementation agent", async () => {
    const root = await project("TEST_STRATEGY_READY");
    await new ArtifactRepository(root).writeTasks({ version: 1, tasks: [task()], blocked: [], completed: [] });
    const opened: Array<{ directory: string; agent: string }> = [];
    const sessions = {
      open: async ({ directory, agent }: { directory: string; agent: string }) => {
        opened.push({ directory, agent });
        const repository = new ArtifactRepository(directory);
        const tasks = await repository.readTasks();
        if (tasks === null) throw new Error("no tasks.json");
        await repository.writeTasks({
          ...tasks,
          completed: [...tasks.completed, "TASK-0001"],
          tasks: tasks.tasks.map((candidate) => (candidate.id === "TASK-0001" ? { ...candidate, status: "passed" } : candidate))
        });
        await mkdir(join(directory, ".hyperflow", "verification"), { recursive: true });
        await writeFile(
          join(directory, ".hyperflow", "verification", "TASK-0001-implementation.json"),
          JSON.stringify({
            taskId: "TASK-0001",
            testCommand: "npm test",
            red: null,
            attempts: [{ attempt: 1, changedFiles: [], summary: null, test: greenTest(), failure: null }],
            changedFiles: [],
            evidencePath: ""
          }),
          "utf8"
        );
        return "ses-worker";
      },
      wait: async () => undefined,
      pendingApprovals: async () => []
    };
    const loop = (await buildCommandRegistryWithPrompts()).find((entry) => entry.name === "hf-loop") as CommandEntry;

    const result = (await loop.run({ root, prompt: "--serial", sessions })) as { mode: string; completed: number };

    expect(result.mode).toBe("serial");
    expect(result.completed).toBe(1);
    expect(opened).toEqual([{ directory: root, agent: "build-engineer" }]);
  });
});

function task(): Task {
  return {
    id: "TASK-0001",
    title: "Implement",
    description: "Implement the feature.",
    type: "implementation",
    priority: "high",
    status: "pending",
    planId: "PLAN-0001",
    specIds: [],
    decisionIds: [],
    dependencies: [],
    expectedTests: [],
    risk: "low",
    parallelizable: true,
    acceptanceCriteria: ["Done."],
    filesLikelyTouched: ["src/one.ts"],
    related_specs: [],
    related_decisions: [],
    depends_on: [],
    blocked_by: [],
    files: [],
    testRefs: []
  };
}

function greenTest() {
  return {
    ok: true,
    command: "npm test",
    exitCode: 0,
    signal: null,
    stdout: "",
    stderr: "",
    durationMs: 1,
    startedAt: "2026-01-01T00:00:00.000Z",
    finishedAt: "2026-01-01T00:00:00.000Z",
    logPath: null
  };
}

describe("explicit command inputs", () => {
  it("recognizes only an explicit flag token", () => {
    expect(hasExplicitFlag("design the approve-button flow", "approve")).toBe(false);
    expect(hasExplicitFlag("please approve", "approve")).toBe(false);
    expect(hasExplicitFlag("--approve", "approve")).toBe(true);
    expect(hasExplicitFlag("--approve --json", "approve")).toBe(true);
    expect(hasExplicitFlag("the confirm dialog", "confirm")).toBe(false);
    expect(hasExplicitFlag("--confirm", "confirm")).toBe(true);
  });

  it("selects a mode from the first positional token only", () => {
    expect(explicitMode("the full design needs a rethink", ["soft", "task", "full"], "soft")).toBe("soft");
    expect(explicitMode("full", ["soft", "task", "full"], "soft")).toBe("full");
    expect(explicitMode("complete TASK-0001", ["begin", "attempt", "complete"], "begin")).toBe("complete");
    expect(explicitMode("TASK-0001 complete", ["begin", "attempt", "complete"], "begin")).toBe("begin");
  });

  it("does not approve a plan from prose and does approve it from the flag", async () => {
    const proseRoot = await projectWithSpec("SPEC_CONFIRMED");
    const prose = await runCommandEntry(findCommandEntry(buildCommandRegistry(), "hf-plan") as CommandEntry, {
      root: proseRoot,
      prompt: "design the approve-button flow"
    });
    expect(prose.ok).toBe(true);
    expect((await new ArtifactRepository(proseRoot).readState())?.approvals.planApproved).toBe(false);

    const flagRoot = await projectWithSpec("SPEC_CONFIRMED");
    const flag = await runCommandEntry(findCommandEntry(buildCommandRegistry(), "hf-plan") as CommandEntry, {
      root: flagRoot,
      prompt: "--approve"
    });
    expect(flag.ok).toBe(true);
    expect((await new ArtifactRepository(flagRoot).readState())?.approvals.planApproved).toBe(true);
  });

  it("reports whether a failed command ran", () => {
    const blocker = { code: "TEST", message: "a blocker" };
    expect(renderCommandBlockers({ ok: false, command: "hf-implement", blockers: [blocker], ran: false, result: null })).toContain("nothing was run");
    expect(renderCommandBlockers({ ok: false, command: "hf-implement", blockers: [blocker], ran: true, result: null })).toContain("ran and reported failure");
    expect(renderCommandBlockers({ ok: false, command: "hf-implement", blockers: [blocker], ran: true, result: null })).not.toContain("nothing was run");
  });

  it("documents the explicit tokens in the packaged prompts", async () => {
    const read = async (name: string) => readFile(join(packagedCommandsDirectory(), `${name}.md`), "utf8");
    expect(await read("hf-plan")).toContain("--approve");
    expect(await read("hf-replan")).toContain("--approve");
    expect(await read("hf-ship")).toContain("--confirm");
    expect(await read("hf-reset")).toContain("--approve");
    expect(await read("hf-fuzz")).toContain("--approve");
    expect(await read("hf-implement")).toContain("first positional token");
  });
});
