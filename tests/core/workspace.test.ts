import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactRepository } from "../../src/core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, createInitialState, type QualityGate, type Task } from "../../src/core/schemas/index.js";
import {
  aggregateWorkspaceGates,
  collectWorkspaceGates,
  detectWorkspaceStacks,
  findUnknownTaskRepositories,
  hf_migrate_workspace,
  loadWorkspace,
  readWorkspaceManifest,
  registerWorkspaceRepository,
  repositoryForTask,
  workspaceManifestPath,
  writeWorkspaceManifest
} from "../../src/core/workspace.js";
import { hf_ingest_prd } from "../../src/tools/prd.js";

/**
 * Scenario tests for the multi-repo spec (tasks 6.13–6.16). The scheduler's
 * side of the repository boundary — dispatch into the bound repository and
 * refusal of an unregistered one — is covered in parallel-execution.test.ts.
 */

const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-workspace-"));
  tempRoots.push(root);
  return root;
}

async function put(root: string, file: string, content: string): Promise<void> {
  const path = join(root, file);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, "utf8");
}

function gate(id: string, status: QualityGate["status"]): QualityGate {
  return { id, name: id, status, command: null, required: true, lastRunAt: null, details: null };
}

function binding(id: string, repo: string | null): Pick<Task, "id" | "repo"> {
  return { id, repo };
}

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

describe("workspace manifest", () => {
  it("treats a project with no manifest as one primary repository", async () => {
    const root = await tempRoot();
    const workspace = await loadWorkspace(root);

    expect(workspace.repositories).toHaveLength(1);
    expect(workspace.primary).toMatchObject({ name: "root", path: ".", role: "primary", absolutePath: root });
  });

  it("registers several repositories with roles and exactly one primary", async () => {
    const root = await tempRoot();
    await registerWorkspaceRepository({ targetDir: root, name: "api", path: "services/api", role: "secondary" });
    await registerWorkspaceRepository({ targetDir: root, name: "web", path: "apps/web", role: "secondary" });

    const manifest = await readWorkspaceManifest(root);
    expect(manifest.repositories.map((repo) => [repo.name, repo.path, repo.role])).toEqual([
      ["root", ".", "primary"],
      ["api", "services/api", "secondary"],
      ["web", "apps/web", "secondary"]
    ]);
    expect(manifest.repositories.filter((repo) => repo.role === "primary")).toHaveLength(1);
  });

  it("refuses a duplicate path or name and leaves the manifest unchanged", async () => {
    const root = await tempRoot();
    await registerWorkspaceRepository({ targetDir: root, name: "api", path: "services/api" });
    const before = await readFile(workspaceManifestPath(root), "utf8");

    await expect(registerWorkspaceRepository({ targetDir: root, name: "api-2", path: "./services/api/" })).rejects.toThrow(
      /already registered: api/
    );
    await expect(registerWorkspaceRepository({ targetDir: root, name: "api", path: "services/other" })).rejects.toThrow(
      /name already registered: api/
    );
    expect(await readFile(workspaceManifestPath(root), "utf8")).toBe(before);
  });

  it("answers membership from the manifest, not by scanning the filesystem", async () => {
    const root = await tempRoot();
    // A repository-looking directory that is not registered is not a member.
    await put(root, "unregistered/package.json", "{}");
    await registerWorkspaceRepository({ targetDir: root, name: "api", path: "services/api" });

    const workspace = await loadWorkspace(root);
    expect(workspace.repositories.map((repo) => repo.name)).toEqual(["root", "api"]);
  });
});

describe("repository-bound tasks (6.13)", () => {
  it("assigns a task without a repository to the primary repository", async () => {
    const root = await tempRoot();
    const secondaryPrimary = await tempRoot();
    // The primary is a registered repository other than the root.
    await writeWorkspaceManifest(root, {
      version: 1,
      repositories: [
        { name: "root", path: ".", role: "secondary" },
        { name: "core", path: secondaryPrimary, role: "primary" }
      ]
    });
    const workspace = await loadWorkspace(root);

    expect(repositoryForTask(workspace, { repo: null })?.name).toBe("core");
    expect(repositoryForTask(workspace, {})?.name).toBe("core");
  });

  it("preserves a registered binding and names an unknown one", async () => {
    const root = await tempRoot();
    await registerWorkspaceRepository({ targetDir: root, name: "api", path: "services/api" });
    const workspace = await loadWorkspace(root);

    expect(repositoryForTask(workspace, { repo: "api" })?.name).toBe("api");
    expect(repositoryForTask(workspace, { repo: "billing" })).toBeNull();
    expect(findUnknownTaskRepositories(workspace, [binding("TASK-0001", "api"), binding("TASK-0002", "billing")])).toEqual([
      { taskId: "TASK-0002", repository: "billing" }
    ]);
  });
});

describe("per-repository stacks and gates (6.14)", () => {
  async function twoRepositoryFixture(): Promise<string> {
    const root = await tempRoot();
    await put(root, "package.json", JSON.stringify({ name: "web", devDependencies: { typescript: "5.0.0", vitest: "1.0.0" }, workspaces: ["packages/*"] }));
    await put(root, "src/index.ts", "export const ok = true;\n");
    await put(root, "packages/ui/package.json", JSON.stringify({ name: "ui" }));
    await put(root, "packages/notes/README.md", "not a package\n");
    await put(root, "services/ml/pyproject.toml", "[project]\nname = \"ml\"\n");
    await put(root, "services/ml/main.py", "print('ok')\n");
    await registerWorkspaceRepository({ targetDir: root, name: "ml", path: "services/ml" });
    return root;
  }

  it("detects each repository's stack separately and attributes workspace packages to their repository", async () => {
    const root = await twoRepositoryFixture();
    const report = await detectWorkspaceStacks({ targetDir: root });

    const byName = Object.fromEntries(report.repositories.map((entry) => [entry.name, entry.stack]));
    expect(byName.root?.languages).toContain("TypeScript");
    expect(byName.root?.languages).not.toContain("Python");
    expect(byName.ml?.languages).toContain("Python");
    expect(byName.ml?.languages).not.toContain("TypeScript");
    expect(byName.root?.packages).toEqual(["packages/ui"]);
    // The declared packages are part of root's detection, not new registrations.
    expect(report.repositories.map((entry) => entry.name)).toEqual(["ml", "root"]);
  });

  it("rolls each repository's own gate record into one report in the primary repository", async () => {
    const root = await twoRepositoryFixture();
    await put(root, ".hyperflow/quality-gates.json", JSON.stringify({ version: CURRENT_SCHEMA_VERSION, gates: [gate("unitTests", "passed"), gate("lint", "failed")] }));
    await put(root, "services/ml/.hyperflow/quality-gates.json", JSON.stringify({ version: CURRENT_SCHEMA_VERSION, gates: [gate("unitTests", "passed")] }));

    const { report, path } = await collectWorkspaceGates(root);

    expect(path).toBe(join(root, ".hyperflow", "verification", "workspace-gates.json"));
    expect(report.primaryRepository).toBe("root");
    const byName = Object.fromEntries(report.repositories.map((entry) => [entry.repository, entry]));
    expect(byName.root?.gates.map((entry) => `${entry.id}:${entry.status}`)).toEqual(["lint:failed", "unitTests:passed"]);
    expect(byName.ml?.gates.map((entry) => `${entry.id}:${entry.status}`)).toEqual(["unitTests:passed"]);
    expect(byName.ml?.evidencePath).toBe(join(root, "services", "ml", ".hyperflow", "quality-gates.json"));
    expect(report.summary).toMatchObject({ passed: 2, failed: 1 });
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual(report);
  });

  it("lists a repository that recorded no gates instead of omitting it", async () => {
    const root = await tempRoot();
    await registerWorkspaceRepository({ targetDir: root, name: "api", path: "services/api" });
    const report = aggregateWorkspaceGates(await loadWorkspace(root), { root: [gate("lint", "passed")] });

    expect(report.repositories.find((entry) => entry.repository === "api")).toMatchObject({ gates: [], summary: { passed: 0 } });
  });
});

describe("PRD ingestion boundary (6.15)", () => {
  it("ingests a PRD from a registered repository outside the project root and attributes it", async () => {
    const root = await tempRoot();
    const docsRepo = await tempRoot();
    await put(docsRepo, "prd/checkout.md", "# Checkout\n\n## Requirements\n- Totals are exact.\n");
    await registerWorkspaceRepository({ targetDir: root, name: "docs", path: docsRepo });

    const result = await hf_ingest_prd({ targetDir: root, prdPath: join(docsRepo, "prd", "checkout.md") });

    expect(result.repository).toBe("docs");
    expect(result.raw).toContain("Totals are exact.");
    expect(await readFile(join(root, ".hyperflow", "prd", "source.md"), "utf8")).toContain("# Checkout");
    expect(JSON.parse(await readFile(result.indexPath, "utf8"))).toMatchObject({ repository: "docs" });
  });

  it("refuses a PRD outside every registered repository and names the path", async () => {
    const root = await tempRoot();
    const elsewhere = await tempRoot();
    await put(elsewhere, "prd.md", "# Elsewhere\n");
    await registerWorkspaceRepository({ targetDir: root, name: "api", path: "services/api" });

    await expect(hf_ingest_prd({ targetDir: root, prdPath: join(elsewhere, "prd.md") })).rejects.toThrow(
      new RegExp(`path traversal policy: ${join(elsewhere, "prd.md").replaceAll("/", "\\/")} is outside every registered repository`)
    );
  });

  it("still honours an explicit allowance for an unregistered path", async () => {
    const root = await tempRoot();
    const elsewhere = await tempRoot();
    await put(elsewhere, "prd.md", "# Elsewhere\n");

    const result = await hf_ingest_prd({ targetDir: root, prdPath: join(elsewhere, "prd.md"), allowExternalPrd: true });
    expect(result.repository).toBeNull();
  });
});

describe("migration (6.16)", () => {
  it("creates a manifest naming the former single repository as primary without touching anything else", async () => {
    const root = await tempRoot();
    const repository = new ArtifactRepository(root);
    await repository.writeState(createInitialState("legacy-app", "2026-01-01T00:00:00.000Z"));
    await put(root, ".hyperflow/quality-gates.json", JSON.stringify({ version: CURRENT_SCHEMA_VERSION, gates: [gate("lint", "passed")] }));
    await put(root, ".hyperflow/specs/SPEC-0001.md", "---\nid: SPEC-0001\n---\nbody\n");
    await put(root, "src/app.ts", "export {};\n");
    const before = await snapshot(root);

    const result = await hf_migrate_workspace({ targetDir: root });

    expect(result.created).toBe(true);
    expect(result.manifest.repositories).toEqual([{ name: "legacy-app", path: ".", role: "primary", stack: null }]);
    const after = await snapshot(root);
    const manifestKey = relative(root, workspaceManifestPath(root));
    expect(Object.keys(after).filter((key) => !(key in before))).toEqual([manifestKey]);
    delete after[manifestKey];
    expect(after).toEqual(before);
  });

  it("is idempotent and keeps a project working as one repository", async () => {
    const root = await tempRoot();
    await hf_migrate_workspace({ targetDir: root });
    const first = await readFile(workspaceManifestPath(root), "utf8");

    const second = await hf_migrate_workspace({ targetDir: root });

    expect(second.created).toBe(false);
    expect(await readFile(workspaceManifestPath(root), "utf8")).toBe(first);
    const workspace = await loadWorkspace(root);
    expect(workspace.repositories).toHaveLength(1);
    expect(repositoryForTask(workspace, { repo: null })?.absolutePath).toBe(root);
  });
});
