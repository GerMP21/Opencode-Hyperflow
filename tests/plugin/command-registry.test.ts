import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { createInitialState, type WorkflowPhase } from "../../src/core/schemas/index.js";
import {
  buildCommandRegistry,
  commandModuleExports,
  findCommandEntry,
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
    expect(outcome.blockers.map((blocker) => blocker.code)).toContain("ILLEGAL_PHASE_TRANSITION");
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
