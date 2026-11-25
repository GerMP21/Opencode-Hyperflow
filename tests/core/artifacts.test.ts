import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository, atomicWriteFile, createBackup, restoreBackup } from "../../src/core/artifacts/index.js";
import { createInitialState, type PlanFrontmatter, type SpecFrontmatter, type TasksFile } from "../../src/core/schemas/index.js";

const now = "2026-01-01T00:00:00.000Z";
const tempRoots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-artifacts-"));
  tempRoots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("artifact-repository", () => {
  it("allocates deterministic IDs and persists canonical state counters", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    await repository.writeState(createInitialState("example-project", now));

    await expect(repository.allocateId("spec")).resolves.toBe("SPEC-0001");
    await expect(repository.allocateId("question")).resolves.toBe("Q-0001");
    await expect(repository.allocateId("decision")).resolves.toBe("DEC-0001");
    await expect(repository.allocateId("plan")).resolves.toBe("PLAN-0001");
    await expect(repository.allocateId("spec")).resolves.toBe("SPEC-0002");

    const state = await repository.readState();
    expect(state?.artifactCounters).toEqual({ spec: 2, question: 1, decision: 1, plan: 1 });
  });

  it("normalizes stale legacy state keys when writing and reading state", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    const legacyState = {
      ...createInitialState("example-project", now),
      project: {
        ...createInitialState("example-project", now).project,
        testRunners: ["Vitest"],
        linters: ["eslint"],
        typecheck: "npm run typecheck"
      }
    };

    await expect(repository.writeState(legacyState)).resolves.toMatchObject({
      project: {
        name: "example-project",
        root: ".",
        languages: [],
        frameworks: [],
        packageManager: null,
        ci: null,
        stackStatus: "unknown"
      }
    });

    const state = await repository.readState();
    expect(state?.project).toMatchObject({
      name: "example-project",
      root: ".",
      languages: [],
      frameworks: [],
      packageManager: null,
      ci: null,
      stackStatus: "unknown"
    });
    expect(state?.project).not.toHaveProperty("testRunners");
    expect(state?.project).not.toHaveProperty("linters");
    expect(state?.project).not.toHaveProperty("typecheck");
  });

  it("validates filenames, schemas, and duplicate IDs before writing artifacts", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    const spec: SpecFrontmatter = {
      id: "SPEC-0001",
      title: "Example spec",
      type: "feature",
      status: "draft",
      source: null,
      related_questions: [],
      related_decisions: [],
      acceptance_criteria: ["Works"],
      edge_cases: []
    };

    expect(repository.validateFilenameId("C:\\project\\.hyperflow\\specs\\SPEC-0001.md", spec.id)).toBe(true);
    await repository.writeSpec({ frontmatter: spec, body: "# Spec\n" });
    await expect(repository.writeSpec({ frontmatter: { ...spec, title: "Updated" }, body: "# Updated\n" })).resolves.toMatchObject({
      frontmatter: { title: "Updated" }
    });
    await expect(repository.writeSpec({ frontmatter: { ...spec, id: "SPEC-9999", type: "unknown" } as unknown as SpecFrontmatter, body: "" })).rejects.toThrow();
  });

  it("writes markdown atomically and creates restorable backups before overwrite", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    const spec: SpecFrontmatter = {
      id: "SPEC-0001",
      title: "Original spec",
      type: "feature",
      status: "draft",
      source: null,
      related_questions: [],
      related_decisions: [],
      acceptance_criteria: ["Works"],
      edge_cases: []
    };

    await repository.writeSpec({ frontmatter: spec, body: "original\n" });
    await repository.writeSpec({ frontmatter: { ...spec, title: "Changed spec" }, body: "changed\n" });

    const specPath = join(root, ".hyperflow", "specs", "SPEC-0001.md");
    const changed = await readFile(specPath, "utf8");
    expect(changed).toContain("Changed spec");

    const backupPath = await createBackup(specPath);
    await atomicWriteFile(specPath, "corrupt\n");
    await restoreBackup(backupPath);

    await expect(readFile(specPath, "utf8")).resolves.toBe(changed);
  });

  it("rejects lock contention and releases PID-owned lock files", async () => {
    const root = await tempRoot();
    const first = new ArtifactRepository(root, { lock: { timeoutMs: 100, retryDelayMs: 10 } });
    const second = new ArtifactRepository(root, { lock: { timeoutMs: 100, retryDelayMs: 10 } });

    await first.acquireLock();
    await expect(second.acquireLock()).rejects.toThrow("Timed out acquiring HyperFlow lock");
    await first.releaseLock();
    await expect(second.acquireLock()).resolves.toMatchObject({ pid: process.pid });
    await second.releaseLock();
  });

  it("stores tasks, allocates task IDs by scanning tasks.json, and rejects duplicate task IDs", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    const tasks: TasksFile = {
      version: 1,
      tasks: [
        {
          id: "TASK-0001",
          title: "Task",
          description: "Test task.",
          type: "implementation",
          priority: "medium",
          status: "pending",
          planId: "PLAN-0001",
          specIds: [],
          decisionIds: [],
          dependencies: [],
          expectedTests: [],
          risk: "low",
          parallelizable: false,
          acceptanceCriteria: ["Task is stored."],
          filesLikelyTouched: ["src/core/artifacts/ArtifactRepository.ts"],
          related_specs: [],
          related_decisions: [],
          depends_on: [],
          blocked_by: [],
          files: [],
          testRefs: []
        }
      ],
      blocked: [],
      completed: []
    };

    await repository.writeTasks(tasks);

    await expect(repository.allocateId("task")).resolves.toBe("TASK-0002");
    await expect(repository.writeTasks({ ...tasks, tasks: [...tasks.tasks, tasks.tasks[0]] })).rejects.toThrow("Duplicate task id rejected");
  });

  it("regenerates active-plan.md as a non-canonical mirror and appends audit JSON lines", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    await repository.writeState({ ...createInitialState("example-project", now), activePlanId: "PLAN-0001" });

    const plan: PlanFrontmatter = {
      id: "PLAN-0001",
      title: "Plan",
      status: "active",
      version: 1,
      related_specs: [],
      related_decisions: [],
      blocked_by: [],
      createdAt: now,
      updatedAt: now
    };

    await repository.writePlan({ frontmatter: plan, body: "# Plan\n" });
    await expect(repository.regenerateActivePlan()).resolves.toBe(join(root, ".hyperflow", "active-plan.md"));
    await expect(readFile(join(root, ".hyperflow", "active-plan.md"), "utf8")).resolves.toContain("# Plan");

    await repository.appendAuditEvent({
      id: "AUD-artifact-test",
      runId: null,
      event: "artifact.written",
      phase: "PLAN_DRAFTED",
      occurredAt: now,
      actor: "system",
      details: { id: "PLAN-0001" }
    });

    const auditLog = await readFile(join(root, ".hyperflow", "audit.log"), "utf8");
    expect(auditLog.trim()).toBe(
      JSON.stringify({
        id: "AUD-artifact-test",
        runId: null,
        event: "artifact.written",
        phase: "PLAN_DRAFTED",
        occurredAt: now,
        actor: "system",
        version: 1,
        details: { id: "PLAN-0001" }
      })
    );

    await expect(
      repository.appendAuditEvent({
        id: "not-valid",
        runId: null,
        event: "bad",
        phase: "PLAN_DRAFTED",
        occurredAt: now,
        actor: "system",
        details: {}
      })
    ).rejects.toThrow();
  });

  it("takes over expired lock files", async () => {
    const root = await tempRoot();
    const lockPath = join(root, ".hyperflow", "state.lock");
    await mkdir(join(root, ".hyperflow"), { recursive: true });
    await writeFile(
      lockPath,
      `${JSON.stringify({ pid: 1, token: "old", acquiredAt: "2020-01-01T00:00:00.000Z", expiresAt: "2020-01-01T00:00:01.000Z" })}\n`,
      "utf8"
    );

    const repository = new ArtifactRepository(root, { lock: { timeoutMs: 100, retryDelayMs: 10 } });
    await expect(repository.acquireLock()).resolves.toMatchObject({ pid: process.pid });
    await repository.releaseLock();
  });
});
