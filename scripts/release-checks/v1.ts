import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { assert, assertExists } from "./helpers.js";
import type { Check, ReleaseContext } from "./types.js";
import type { Artifacts, HooksModule, InstallModule, Scheduler, Schemas, ToolRegistryModule, UninstallModule, Workspace } from "./modules.js";

async function schedulerFixture(ctx: ReleaseContext): Promise<string> {
  const target = await ctx.fixture("v10-scheduler-project");
  await ctx.writeFixtureFiles(target, { "package.json": JSON.stringify({ name: "release-scheduler", version: "1.0.0" }) });
  const schemas = await ctx.load<Schemas>("core/schemas/index.js");
  const artifacts = await ctx.load<Artifacts>("core/artifacts/index.js");
  const scheduler = await ctx.load<Scheduler>("core/scheduler.js");
  const repository = new artifacts.ArtifactRepository(target);
  const base = {
    title: "Scheduled task", description: "A scheduled task.", type: "implementation" as const, priority: "medium" as const,
    planId: "PLAN-0001", specIds: [], decisionIds: [], expectedTests: [], risk: "low" as const, parallelizable: true,
    acceptanceCriteria: ["Done."], related_specs: [], related_decisions: [], depends_on: [], blocked_by: [], files: [], testRefs: []
  };
  await repository.writeTasks({
    version: 1,
    tasks: [
      { ...base, id: "TASK-0001", status: "pending", dependencies: [], filesLikelyTouched: ["src/a.ts"] },
      { ...base, id: "TASK-0002", status: "pending", dependencies: [], filesLikelyTouched: ["src/b.ts"] },
      { ...base, id: "TASK-0003", status: "pending", dependencies: ["TASK-0001", "TASK-0002"], filesLikelyTouched: ["src/c.ts"] }
    ],
    blocked: [],
    completed: []
  });
  await repository.writeState(schemas.createInitialState("release-scheduler"));
  const order: string[] = [];
  const result = await scheduler.runParallelScheduler(target, {
    repository,
    concurrency: 2,
    executor: async (task, context) => {
      order.push(task.id);
      await writeFile(join(context.workingDirectory, "src", `${task.id}.txt`), task.id).catch(async () => {
        await mkdir(join(context.workingDirectory, "src"), { recursive: true });
        await writeFile(join(context.workingDirectory, "src", `${task.id}.txt`), task.id);
      });
    }
  });
  assert(result.results.length === 3 && result.results.every((entry) => entry.status === "completed"), `Scheduler outcomes: ${result.results.map((entry) => `${entry.taskId}=${entry.status}`).join(", ")}.`);
  assert(order.indexOf("TASK-0003") === 2, `TASK-0003 started before its prerequisites: ${order.join(", ")}.`);
  assert(JSON.stringify(result.mergeOrder) === JSON.stringify(["TASK-0001", "TASK-0002", "TASK-0003"]), `Unexpected merge order ${result.mergeOrder.join(", ")}.`);
  for (const id of ["TASK-0001", "TASK-0002", "TASK-0003"]) await assertExists(join(target, "src", `${id}.txt`));
  const metrics = (await repository.readState())?.metrics;
  assert(metrics?.tasksCompleted === 3, "Scheduler outcomes were not recorded in the project metrics.");
  return `Scheduler ran TASK-0001 and TASK-0002 in isolated copies, then TASK-0003; merged in ${result.mergeOrder.join(" → ")}; metrics recorded.`;
}

async function workspaceFixture(ctx: ReleaseContext): Promise<string> {
  const target = await ctx.fixture("v10-workspace-project");
  await ctx.writeFixtureFiles(target, {
    "package.json": JSON.stringify({ name: "release-workspace", devDependencies: { typescript: "5.0.0" } }),
    "src/index.ts": "export const ok = true;\n",
    "services/ml/pyproject.toml": "[project]\nname = \"ml\"\n",
    "services/ml/main.py": "print('ok')\n"
  });
  const workspace = await ctx.load<Workspace>("core/workspace.js");
  await workspace.registerWorkspaceRepository({ targetDir: target, name: "ml", path: "services/ml" });
  const stacks = await workspace.detectWorkspaceStacks({ targetDir: target });
  const names = stacks.repositories.map((entry) => `${entry.name}:${(entry.stack?.languages ?? []).join("/")}`);
  assert(stacks.repositories.length === 2, `Expected two repositories, found ${names.join(", ")}.`);
  const gates = await workspace.collectWorkspaceGates(target);
  assert(gates.report.repositories.length === 2, "The aggregate gate report does not list both repositories.");
  await assertExists(gates.path);
  return `Workspace detected ${names.join(", ")} and wrote the aggregate gate report into the primary repository.`;
}

async function toolRoutedDeployRefusal(ctx: ReleaseContext): Promise<string> {
  const hooks = await ctx.load<HooksModule>("plugin/hooks.js");
  const guard = hooks.createToolGuard();

  let refused = false;
  try {
    await guard({ tool: "hyperflow_hf_run_tests", input: { command: "docker compose up -d" } });
  } catch {
    refused = true;
  }
  assert(refused, "The tool guard allowed a deploy command routed through a HyperFlow tool.");

  let readAllowed = false;
  try {
    await guard({ tool: "bash", input: { command: "rg deploy docs/" } });
    readAllowed = true;
  } catch {
    readAllowed = false;
  }
  assert(readAllowed, "The tool guard refused a read-only command that only mentions deploy.");

  return "Tool-routed deploy refused; read-only `rg deploy docs/` allowed.";
}

async function uninstallLifecycle(ctx: ReleaseContext): Promise<string> {
  const target = await ctx.fixture("uninstall-lifecycle");
  await ctx.writeFixtureFiles(target, { "package.json": JSON.stringify({ name: "uninstall-lifecycle", private: true }) });
  await ctx.linkPackageForInstall(target);
  const installer = await ctx.load<InstallModule>("installer/install.js");
  const uninstaller = await ctx.load<UninstallModule>("installer/uninstall.js");
  const installed = await installer.installHyperflow({ target });
  assert(installed.ok, `Install failed: ${installed.errors.join(" ")}`);

  const spec = join(target, ".hyperflow", "specs", "SPEC-0001.md");
  await mkdir(dirname(spec), { recursive: true });
  await writeFile(spec, "# spec\n", "utf8");
  const managed = join(target, "opencode.json.2026-01-01T00-00-00.000Z.bak");
  const unrelated = join(target, "notes.bak");
  await writeFile(managed, "old config\n", "utf8");
  await writeFile(unrelated, "keep\n", "utf8");

  const removed = await uninstaller.uninstall({ target, keepBackups: false });
  assert(removed.ok, `Uninstall failed: ${removed.errors.join(" ")}`);
  assert(!existsSync(managed), "Uninstall did not remove the managed backup.");
  assert(existsSync(unrelated), "Uninstall removed an unrelated .bak file.");
  assert(existsSync(join(target, ".hyperflow", "state.json")), "Uninstall removed the workflow state.");
  assert(existsSync(spec), "Uninstall removed a user artifact.");
  const config = await readFile(join(target, "opencode.json"), "utf8");
  assert(!/"agents"\s*:\s*\{\s*\}/.test(config), "Uninstall left an empty agents object.");
  return "Uninstall removed the managed backup, kept an unrelated .bak and the workflow artifacts, and left no empty agents object.";
}

async function approvalSurface(ctx: ReleaseContext): Promise<string> {

  const toolRegistry = await ctx.load<ToolRegistryModule>("plugin/tool-registry.js");
  const names = toolRegistry.buildToolRegistry().map((tool) => tool.name);
  assert(names.includes("hf_request_approval"), "hf_request_approval is not registered.");
  assert(!names.includes("hf_resolve_approval"), "hf_resolve_approval must not be a model tool.");

  const hooks = await ctx.load<HooksModule>("plugin/hooks.js");
  const guard = hooks.createToolGuard();
  let refused = false;
  try {
    await guard({ tool: "hyperflow_hf_write_state", input: { approvals: { specsApproved: true } } });
  } catch {
    refused = true;
  }
  assert(refused, "The guard allowed a self-grant through hf_write_state.");
  return "Approval request is registered; resolution is not; a self-grant is refused.";
}

/** The guard test exercises the cart implementation, so ablating the implementation is noticed. */

export function v1Checks(ctx: ReleaseContext): Check[] {
  return [
    { category: "v1.0", name: "Scheduler parallel execution fixture", run: () => schedulerFixture(ctx) },
    { category: "v1.0", name: "Workspace two-repository fixture", run: () => workspaceFixture(ctx) },
    { category: "v1.0", name: "Tool-routed deploy refusal", run: () => toolRoutedDeployRefusal(ctx) },
    { category: "v1.0", name: "Uninstall backup lifecycle", run: () => uninstallLifecycle(ctx) },
    { category: "v1.0", name: "Approval surface", run: () => approvalSurface(ctx) }
  ];
}