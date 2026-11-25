#!/usr/bin/env node

/**
 * Release qualification.
 *
 * Runs the built package end to end against fixture projects and writes an
 * evidence file. Two properties matter more than any single check:
 *
 *  - It never writes into the repository. Every fixture lives under one
 *    temporary root that is removed afterwards, and the evidence file goes to
 *    a temporary path unless `--evidence <path>` names one. Run it through
 *    `scripts/run-release-check.mjs` (`npm run release:check`), which also
 *    compiles this file outside the tree.
 *  - It calls the real command modules with their real signatures. Each module
 *    is typed from the package's own emitted declarations
 *    (`typeof import("../dist/...")`), so a signature change is a compile
 *    error here instead of a silently wrong cast.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { releaseCheckConfig } from "./release-check.config.js";

type Status = "pass" | "fail" | "skip";

interface CheckResult {
  readonly category: string;
  readonly name: string;
  readonly status: Status;
  readonly durationMs: number;
  readonly details: string;
}

interface CommandResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
}

interface StackMatrixEntry {
  readonly name: string;
  readonly directory: string;
  readonly files: Record<string, string>;
  readonly expectedLanguages: readonly string[];
  readonly expectedTestRunners: readonly string[];
}

type Tools = typeof import("../dist/tools/index.js");
type StackDetection = typeof import("../dist/adapters/stack-detection.js");
type Scheduler = typeof import("../dist/core/scheduler.js");
type Workspace = typeof import("../dist/core/workspace.js");
type Schemas = typeof import("../dist/core/schemas/index.js");
type Migrations = typeof import("../dist/core/schemas/migrations.js");
type Artifacts = typeof import("../dist/core/artifacts/index.js");
type InitModule = typeof import("../dist/workflows/commands/init.js");
type SpecModule = typeof import("../dist/workflows/commands/spec.js");
type LoadPrdModule = typeof import("../dist/workflows/commands/load-prd.js");
type ClarifyModule = typeof import("../dist/workflows/commands/clarify.js");
type PlanModule = typeof import("../dist/workflows/commands/plan.js");
type ReplanModule = typeof import("../dist/workflows/commands/replan.js");
type TasksModule = typeof import("../dist/workflows/commands/tasks.js");
type TestmapModule = typeof import("../dist/workflows/commands/testmap.js");
type NextModule = typeof import("../dist/workflows/commands/next.js");
type ImplementModule = typeof import("../dist/workflows/commands/implement.js");
type VerifyModule = typeof import("../dist/workflows/commands/verify.js");
type ShipModule = typeof import("../dist/workflows/commands/ship.js");
type BugfixModule = typeof import("../dist/workflows/commands/bugfix.js");
type RefactorModule = typeof import("../dist/workflows/commands/refactor.js");
type AblateModule = typeof import("../dist/workflows/commands/ablate.js");
type HooksModule = typeof import("../dist/plugin/hooks.js");
type AgentPostureModule = typeof import("../dist/installer/agent-posture.js");
type InstallModule = typeof import("../dist/installer/install.js");
type UninstallModule = typeof import("../dist/installer/uninstall.js");
type ToolRegistryModule = typeof import("../dist/plugin/tool-registry.js");

const root = process.env.HYPERFLOW_RELEASE_ROOT ?? findProjectRoot(dirname(fileURLToPath(import.meta.url)));
const cliPath = join(root, "dist", "cli.js");
const jsonOutput = process.argv.includes("--json");
const keepFixtures = process.argv.includes("--keep-fixtures");
const evidenceArgument = argumentValue("--evidence");
const colors = {
  pass: "\u001b[32m",
  fail: "\u001b[31m",
  skip: "\u001b[33m",
  reset: "\u001b[0m"
} as const;

let fixtureRoot = "";

async function main(): Promise<void> {
  const suiteStart = Date.now();
  fixtureRoot = await mkdtemp(join(tmpdir(), "hyperflow-release-fixtures-"));
  const evidencePath = evidenceArgument === null
    ? join(await mkdtemp(join(tmpdir(), "hyperflow-release-evidence-")), "release-check.txt")
    : resolve(evidenceArgument);
  await mkdir(dirname(evidencePath), { recursive: true });

  const results: CheckResult[] = [];
  try {
    for (const check of checks()) {
      const started = Date.now();
      try {
        const details = await check.run();
        const result = { category: check.category, name: check.name, status: "pass" as const, durationMs: Date.now() - started, details };
        results.push(result);
        printResult(result);
      } catch (error) {
        const result = { category: check.category, name: check.name, status: "fail" as const, durationMs: Date.now() - started, details: errorMessage(error) };
        results.push(result);
        printResult(result);
      }
    }
  } finally {
    if (!keepFixtures) await rm(fixtureRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }

  const durationMs = Date.now() - suiteStart;
  await writeFile(evidencePath, renderEvidence(results, durationMs));

  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify({ ok: !hasFailures(results), durationMs, evidencePath, fixtureRoot: keepFixtures ? fixtureRoot : null, results }, null, 2)}\n`);
  } else {
    process.stdout.write(`\nEvidence written to ${evidencePath}\n`);
    if (keepFixtures) process.stdout.write(`Fixtures kept at ${fixtureRoot}\n`);
    process.stdout.write(`Release check ${hasFailures(results) ? "failed" : "passed"}: ${count(results, "pass")} passed, ${count(results, "fail")} failed, ${count(results, "skip")} skipped in ${formatDuration(durationMs)}\n`);
  }

  process.exitCode = hasFailures(results) ? 1 : 0;
}

function checks(): Array<{ category: string; name: string; run: () => Promise<string> }> {
  return [
    { category: "Foundation", name: "Package build", run: packageBuild },
    { category: "Foundation", name: "npm pack dry-run", run: packagePackDryRun },
    { category: "Foundation", name: "Package metadata and release history", run: packageMetadata },
    { category: "Foundation", name: "Package export map", run: packageExports },
    { category: "Foundation", name: "Packed install resolves and loads", run: installedShimImport },
    { category: "Foundation", name: "Missing dependency refusal", run: missingDependencyRefusal },
    { category: "Foundation", name: "Schema migration registry", run: schemaMigrations },
    { category: "Foundation", name: "Installer dry-run/install/reinstall/conflict detection", run: installerMatrix },
    { category: "Foundation", name: "Doctor healthy/corrupt/partial states", run: doctorMatrix },
    { category: "Foundation", name: "Agent permission posture", run: agentPosture },
    { category: "Foundation", name: "Stack detection matrix", run: stackDetectionMatrix },
    { category: "MVP", name: "Workflow journey init → verify → ship → handoff", run: mvpWorkflowJourney },
    { category: "MVP", name: "Python workflow journey init → verify → ship → handoff", run: pythonWorkflowJourney },
    { category: "v0.2", name: "Bugfix workflow fixture", run: bugfixWorkflow },
    { category: "v0.2", name: "Refactor workflow fixture", run: refactorWorkflow },
    { category: "v0.2", name: "CI generation and ship refusal fixture", run: shipQualityFixture },
    { category: "v0.3", name: "Fuzz ablation drift quality fixture", run: advancedQualityFixture },
    { category: "v1.0", name: "Scheduler parallel execution fixture", run: schedulerFixture },
    { category: "v1.0", name: "Workspace two-repository fixture", run: workspaceFixture },
    { category: "v1.0", name: "Tool-routed deploy refusal", run: toolRoutedDeployRefusal },
    { category: "v1.0", name: "Uninstall backup lifecycle", run: uninstallLifecycle },
    { category: "v1.0", name: "Approval surface", run: approvalSurface }
  ];
}

async function load<T>(relative: string): Promise<T> {
  return await import(pathToFileURL(join(root, "dist", relative)).href) as T;
}

async function agentPosture(): Promise<string> {
  const posture = await load<AgentPostureModule>("installer/agent-posture.js");
  const directory = join(root, "src", "assets", "opencode", "agents");
  const files = (await readdir(directory)).filter((entry) => entry.endsWith(".md"));
  const assets = await Promise.all(
    files.map(async (entry) => ({ path: entry, content: await readFile(join(directory, entry), "utf8") }))
  );
  const violations = posture.validateAgentPosture(assets);
  assert(
    violations.length === 0,
    `Agent posture violations: ${violations.map((violation) => `${violation.file}:${violation.key}=${violation.value}`).join(", ")}`
  );
  return `${String(files.length)} agents declare ask or deny for edits and shell.`;
}

async function packageBuild(): Promise<string> {
  const result = await run("npm", ["run", "build"], root);
  assertExit(result, 0, "npm run build");
  await assertExists(cliPath);
  const generatedCli = await readFile(cliPath, "utf8");
  assert(!generatedCli.includes("../tools/"), "Generated dist/cli.js still contains root-relative ../tools imports after npm run build.");
  return "npm run build exited 0 and dist/cli.js exists with normalized generated imports.";
}

async function packagePackDryRun(): Promise<string> {
  const result = await run("npm", ["pack", "--dry-run", "--json"], root);
  assertExit(result, 0, "npm pack --dry-run");
  const parsed = parseJson(result.stdout) as Array<{ files: Array<{ path: string }> }> | Record<string, { files: Array<{ path: string }> }>;
  const entry = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
  const files = (entry?.files ?? []).map((file) => file.path);
  const agents = files.filter((file) => /^dist\/assets\/opencode\/agents\/[^/]+\.md$/.test(file)).length;
  const commands = files.filter((file) => /^dist\/assets\/opencode\/commands\/[^/]+\.md$/.test(file)).length;
  const skills = files.filter((file) => /^dist\/assets\/opencode\/skills\/[^/]+\/SKILL\.md$/.test(file)).length;
  assert(agents === 16 && commands === 21 && skills === 37, `Packed asset counts are agents=${String(agents)}, commands=${String(commands)}, skills=${String(skills)}; expected 16/21/37.`);
  for (const required of ["dist/index.js", "dist/cli.js", "dist/plugin/define.js"]) assert(files.includes(required), `Packed files are missing ${required}.`);
  assert(!files.some((file) => file.startsWith("src/")), "The tarball still ships src/ files.");
  assert(files.length < 500, `The tarball lists ${String(files.length)} files; expected under 500.`);
  return `npm pack --dry-run lists ${String(files.length)} files: 16 agents, 21 command bodies, 37 skills, the plugin entry points, and no src/ tree.`;
}

async function packageMetadata(): Promise<string> {
  const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as {
    version: string;
    repository?: { url?: string };
    homepage?: string;
    bugs?: { url?: string };
  };
  const base = "https://github.com/GerMP21/Opencode-Hyperflow";
  assert(manifest.repository?.url === base, `repository.url is ${String(manifest.repository?.url)}; expected ${base}.`);
  assert((manifest.homepage ?? "").startsWith(base), `homepage is ${String(manifest.homepage)}; expected ${base}.`);
  assert((manifest.bugs?.url ?? "").startsWith(base), `bugs.url is ${String(manifest.bugs?.url)}; expected ${base}.`);

  const changelog = await readFile(join(root, "CHANGELOG.md"), "utf8");
  const escaped = manifest.version.replaceAll(".", "\\.");
  assert(
    new RegExp(`^## \\[${escaped}\\] — \\d{4}-\\d{2}-\\d{2}`, "m").test(changelog),
    `CHANGELOG.md has no dated entry for version ${manifest.version}.`
  );

  const readme = await readFile(join(root, "README.md"), "utf8");
  assert(readme.includes(`version \`${manifest.version}\``), `README.md does not state the manifest version ${manifest.version}.`);
  return `Version ${manifest.version} is recorded in the changelog and README; repository URLs point at ${base}.`;
}

async function packageExports(): Promise<string> {
  const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as {
    files: string[];
    exports: Record<string, { import?: string; types?: string } | string>;
  };
  assert(!manifest.files.includes("src/assets"), "files still ships the duplicate src/assets tree.");

  const rootExport = manifest.exports["."];
  assert(
    typeof rootExport === "object" && rootExport.import === "./dist/index.js" && rootExport.types === "./dist/index.d.ts",
    "The package root export does not map to dist/index.js and dist/index.d.ts."
  );
  await assertExists(join(root, "dist", "index.js"));
  await assertExists(join(root, "dist", "index.d.ts"));

  const distExport = manifest.exports["./dist/*.js"];
  assert(
    typeof distExport === "object" && distExport.types === "./dist/*.d.ts",
    "The ./dist/*.js export does not map types to ./dist/*.d.ts."
  );
  assert(!("./dist/*" in manifest.exports), "The broad ./dist/* export with a bare types path is still present.");
  return "Export map resolves the package root and ./dist/*.js to .js/.d.ts; src/assets is not shipped.";
}

async function installedShimImport(): Promise<string> {
  // Mirror the documented flow: the packed package is installed as a project
  // dependency first, then the installer runs, then the host loads the shim.
  const workspace = await fixture("packed-install");
  const project = join(workspace, "project");
  await mkdir(project, { recursive: true });
  await writeFile(join(project, "package.json"), JSON.stringify({ name: "packed-install", private: true }, null, 2));

  const packed = await run("npm", ["pack", "--json", "--pack-destination", workspace], root);
  assertExit(packed, 0, "npm pack");
  const packedJson = parseJson(packed.stdout) as Array<{ filename: string }> | Record<string, { filename: string }>;
  const packedEntry = Array.isArray(packedJson) ? packedJson[0] : Object.values(packedJson)[0];
  const filename = packedEntry?.filename;
  assert(typeof filename === "string" && filename.length > 0, `npm pack did not report a tarball: ${packed.stdout}`);

  const installed = await run(
    "npm",
    ["install", "--no-save", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline", join(workspace, filename)],
    project,
  );
  assertExit(installed, 0, `npm install ${filename}`);

  const installedCli = join(project, "node_modules", "opencode-hyperflow", "dist", "cli.js");
  assert(existsSync(installedCli), "The installed tarball does not contain dist/cli.js.");
  assertJsonOk(await run(process.execPath, [installedCli, "install", "--target", project, "--json"], project), true, "packed package install");

  const entry = join(project, ".opencode", "plugins", "hyperflow", "index.js");
  const script = `import(${JSON.stringify(pathToFileURL(entry).href)}).then((module)=>{const plugin=module.default;if(!plugin||plugin.id!=="hyperflow"||typeof plugin.setup!=="function")process.exit(2)}).catch((error)=>{console.error(error.message);process.exit(3)})`;
  const imported = await run(process.execPath, ["--input-type=module", "-e", script], project);
  assertExit(imported, 0, "installed shim import");
  return "The packed tarball installs as a project dependency, the installer completes, and the installed shim imports the hyperflow plugin definition.";
}

async function missingDependencyRefusal(): Promise<string> {
  const target = await fixture("missing-dependency-install");
  await writeFixtureFiles(target, { "package.json": JSON.stringify({ name: "missing-dependency", private: true }, null, 2) });

  const refused = await cli(["install", "--target", target, "--json"]);
  assertJsonOk(refused, false, "install without the package dependency");
  assert(refused.stdout.includes("npm install --save-dev opencode-hyperflow"), "The refusal did not name the package command.");
  assert(!existsSync(join(target, ".opencode")), "The refused install wrote .opencode.");
  assert(!existsSync(join(target, "opencode.json")), "The refused install wrote the configuration.");
  assert(!existsSync(join(target, ".hyperflow")), "The refused install wrote .hyperflow.");

  const dryRun = await cli(["install", "--target", target, "--dry-run", "--json"]);
  assertJsonOk(dryRun, true, "dry run without the package dependency");
  assert(dryRun.stdout.includes("npm install --save-dev opencode-hyperflow"), "The dry run did not report the unresolved package.");
  assert(!existsSync(join(target, ".opencode")), "The dry run wrote .opencode.");

  const allowed = await cli(["install", "--target", target, "--json", "--allow-unresolved"]);
  assertJsonOk(allowed, true, "--allow-unresolved install");
  assert(existsSync(join(target, ".opencode", "plugins", "hyperflow", "index.js")), "--allow-unresolved did not write the plugin entry.");

  const doctor = await cli(["doctor", "--target", target, "--json"]);
  assertJsonOk(doctor, false, "doctor with an unresolved package");
  assert(doctor.stdout.includes("PLUGIN_PACKAGE_UNRESOLVED"), "Doctor did not fail on the unresolved package.");
  return "Install refused an unresolved package without writing, the dry run reported it and exited 0, and doctor failed while the package stayed absent.";
}

/** Makes the implementation package resolvable from a fixture's plugin dir. */
async function linkPackageForInstall(target: string): Promise<void> {
  const destination = join(target, "node_modules", "opencode-hyperflow");
  await mkdir(dirname(destination), { recursive: true });
  await symlink(root, destination, "dir");
}

async function schemaMigrations(): Promise<string> {
  const schemas = await load<Schemas>("core/schemas/index.js");
  const migrations = await load<Migrations>("core/schemas/migrations.js");
  const registered = migrations.registeredMigrations();
  assert(registered.length > 0, "No schema migrations are registered.");
  const migrated = migrations.migrateState(schemas.createInitialState("release-check"));
  assert(!migrated.recovered, "Valid current state unexpectedly recovered instead of migrating cleanly.");
  const recovered = migrations.migrateState({ version: 999 }, { recoverInvalid: true, projectName: "release-recovered" });
  assert(recovered.recovered && recovered.state.phase === "BLOCKED", "Invalid state recovery did not produce a blocked recovered state.");
  return `Registered migrations: ${String(registered.length)}; current state migrated; unsupported state recovered to BLOCKED.`;
}

async function installerMatrix(): Promise<string> {
  const target = await fixture("empty-project");
  await writeFixtureFiles(target, { "package.json": JSON.stringify({ name: "release-installer", version: "1.0.0" }, null, 2) });
  await linkPackageForInstall(target);
  const beforeDryRun = await snapshotDirectory(target);
  const dryRun = await cli(["install", "--target", target, "--dry-run", "--json"]);
  assertJsonOk(dryRun, true, "installer dry-run");
  assert(await snapshotDirectory(target) === beforeDryRun, "Installer dry-run wrote into the project.");
  const install = await cli(["install", "--target", target, "--json"]);
  assertJsonOk(install, true, "installer install");
  const afterInstall = await snapshotDirectory(target);
  const reinstall = await cli(["install", "--target", target, "--json"]);
  assertJsonOk(reinstall, true, "installer reinstall");
  assert(await snapshotDirectory(target) === afterInstall, "Installer reinstall changed fixture contents unexpectedly.");

  // A user-modified managed file is a conflict: the installer refuses by default.
  const conflict = await fixture("conflicting-install-project");
  await writeFixtureFiles(conflict, {
    "package.json": JSON.stringify({ name: "release-conflict", version: "1.0.0" }, null, 2),
    ".opencode/agents/ablation-analyst.md": "# my own agent\n"
  });
  const conflictResult = await cli(["install", "--target", conflict, "--json"]);
  assertJsonOk(conflictResult, false, "installer conflict detection");
  assert(await readFile(join(conflict, ".opencode", "agents", "ablation-analyst.md"), "utf8") === "# my own agent\n", "Installer overwrote a user-modified agent without --force.");
  return "Installer dry-run wrote nothing, install and reinstall were idempotent, and a user-modified agent was refused and left intact.";
}

async function doctorMatrix(): Promise<string> {
  const healthy = await fixture("existing-opencode-project");
  await writeFixtureFiles(healthy, { ...mvpFiles("doctor-healthy"), ".git/HEAD": "ref: refs/heads/main\n" });
  await linkPackageForInstall(healthy);
  assertJsonOk(await cli(["install", "--target", healthy, "--json"]), true, "healthy install");
  assertExit(await cli(["init", "--target", healthy, "--json"]), 0, "healthy init");
  await clearMissingDependencies(healthy);
  const healthyDoctor = await cli(["doctor", "--target", healthy, "--json"]);
  assertJsonOk(healthyDoctor, true, "healthy doctor");

  const corrupt = await fixture("corrupt-hyperflow-state");
  await writeFixtureFiles(corrupt, { "package.json": JSON.stringify({ name: "doctor-corrupt", version: "1.0.0" }, null, 2) });
  await linkPackageForInstall(corrupt);
  assertJsonOk(await cli(["install", "--target", corrupt, "--json"]), true, "corrupt install");
  await writeFile(join(corrupt, ".hyperflow", "state.json"), "{\"version\":1,\"phase\":\"NOT_A_PHASE\"}\n");
  const corruptDoctor = await cli(["doctor", "--target", corrupt, "--json"]);
  assertJsonOk(corruptDoctor, false, "corrupt doctor");
  assert(corruptDoctor.stdout.includes("CORRUPT_STATE"), "Corrupt doctor output did not identify corrupt state.");

  const partial = await fixture("partial-install-project");
  await writeFixtureFiles(partial, { "package.json": JSON.stringify({ name: "doctor-partial", version: "1.0.0" }, null, 2), ".hyperflow/specs/.gitkeep": "" });
  const partialDoctor = await cli(["doctor", "--target", partial, "--json"]);
  assertJsonOk(partialDoctor, false, "partial doctor");
  assert(partialDoctor.stdout.includes("PARTIAL_INSTALL"), "Partial doctor output did not identify partial install.");
  return "Doctor passed a healthy install and failed corrupt-state and partial-install fixtures with diagnostic codes.";
}

async function stackDetectionMatrix(): Promise<string> {
  const detection = await load<StackDetection>("adapters/stack-detection.js");
  const entries = releaseCheckConfig.stackMatrix as readonly StackMatrixEntry[];
  const outcomes = await Promise.all(entries.map(async (entry) => {
    const target = await fixture(entry.directory);
    await writeFixtureFiles(target, entry.files);
    const stack = await detection.detectStack(target);
    for (const language of entry.expectedLanguages) assert(stack.languages.includes(language), `${entry.name} did not detect ${language}.`);
    for (const runner of entry.expectedTestRunners) assert(stack.testRunners.includes(runner), `${entry.name} did not detect ${runner}.`);
    if (entry.expectedLanguages.length === 0) assert(stack.languages.length === 0, `${entry.name} should not detect languages.`);
    if (entry.expectedTestRunners.length === 0) assert(stack.testRunners.length === 0, `${entry.name} should not detect test runners.`);
    return entry.name;
  }));
  return `Detected stack matrix entries: ${outcomes.join(", ")}.`;
}

async function mvpWorkflowJourney(): Promise<string> {
  const target = await fixture("mvp-workflow-project");
  await writeFixtureFiles(target, { ...mvpFiles("release-mvp"), ".github/workflows/ci.yml": "name: existing\n" });
  const init = await load<InitModule>("workflows/commands/init.js");
  const spec = await load<SpecModule>("workflows/commands/spec.js");
  const loadPrd = await load<LoadPrdModule>("workflows/commands/load-prd.js");
  const clarify = await load<ClarifyModule>("workflows/commands/clarify.js");
  const plan = await load<PlanModule>("workflows/commands/plan.js");
  const replan = await load<ReplanModule>("workflows/commands/replan.js");
  const tasks = await load<TasksModule>("workflows/commands/tasks.js");
  const testmap = await load<TestmapModule>("workflows/commands/testmap.js");
  const next = await load<NextModule>("workflows/commands/next.js");
  const implement = await load<ImplementModule>("workflows/commands/implement.js");
  const verify = await load<VerifyModule>("workflows/commands/verify.js");
  const ship = await load<ShipModule>("workflows/commands/ship.js");
  const tools = await load<Tools>("tools/index.js");
  const artifacts = await load<Artifacts>("core/artifacts/index.js");
  const steps: string[] = [];
  const step = (name: string, ok: boolean, detail = ""): void => {
    assert(ok, `mvp ${name} failed${detail === "" ? "" : `: ${detail}`}`);
    steps.push(name);
  };

  step("init", (await init.runInitCommand({ target, json: true })).ok);
  step("spec", (await spec.runSpecCommand({ target, text: "# Inline checkout spec\n\n## Requirement\n- Preserve checkout totals while release qualification runs." })).ok);
  step("load-prd", (await loadPrd.runLoadPrdCommand({ target, path: "docs/prd.md" })).ok);
  // Answer whatever questions the PRD actually produced; a clear PRD produces none.
  const questionIds = (await readdir(join(target, ".hyperflow", "questions")).catch(() => [] as string[]))
    .map((entry) => /^(Q-\d{4})\.md$/.exec(entry)?.[1])
    .filter((id): id is string => id !== undefined);
  const answers = Object.fromEntries(questionIds.map((id) => [id, "Use TypeScript with Vitest for release qualification."]));
  step(`clarify (${String(questionIds.length)} question(s))`, (await clarify.runClarifyCommand({ target, answers })).ok);
  step("plan --approve", (await plan.runPlanCommand({ target, approve: true })).ok);
  step("replan --approve", (await replan.runReplanCommand({ target, feedback: "Keep the release qualification task small and fixture-driven.", approve: true })).ok);
  step("tasks", (await tasks.runTasksCommand({ target })).ok);
  step("testmap", (await testmap.runTestmapCommand({ target })).ok);

  const selected = await next.runNextCommand({ target });
  step("next", selected.ok && selected.task !== null, selected.reason);
  const taskId = selected.task?.id ?? "";

  // Red, then green, through the three lifecycle actions.
  // Red: the guard expects a total the current implementation does not produce.
  const cartPath = join(target, "src", "cart.js");
  await writeFile(cartPath, "export function total(items) { return items.length; }\n");
  const begun = await implement.runImplementCommand({ target, taskId, action: "begin" });
  step("implement begin (red)", begun.ok, begun.message);
  await writeFile(cartPath, "export function total(items) { return items.reduce((sum, item) => sum + item, 0); }\n");
  const attempt = await implement.runImplementCommand({ target, taskId, action: "attempt", changedFiles: ["src/cart.js"], summary: "Sum the cart items." });
  step("implement attempt (green)", attempt.ok, attempt.message);
  const completed = await implement.runImplementCommand({ target, taskId, action: "complete" });
  step("implement complete", completed.ok, completed.message);

  // The advanced gates need recorded runs before verification can pass.
  const fuzzRun = await tools.hf_run_fuzz({ targetDir: target, mode: "smoke", runs: 12, seed: 7, command: "node fuzz-harness.mjs" });
  step("fuzz smoke", fuzzRun.ok, fuzzRun.run.details ?? fuzzRun.run.status);
  const ablation = await tools.hf_run_ablation({ targetDir: target, target: "cart-total", targetFile: "src/cart.js", find: "sum + item", replace: "sum", command: "node test-guard.mjs" });
  step("ablation", ablation.ok, ablation.status);

  const verified = await verify.runVerifyCommand({ target });
  const failing = verified.verification.report.gates.filter((gate) => gate.required && gate.status !== "passed").map((gate) => `${gate.id}=${gate.status}: ${gate.details ?? ""}`);
  step("verify → VERIFIED", verified.ok && verified.kernel.phaseAfter === "VERIFIED", failing.join("; "));
  const shipped = await ship.runShipCommand({ target, confirmDirty: true });
  step("ship", shipped.ok, shipped.blockers.map((blocker) => `${blocker.code}: ${blocker.message}`).join("; "));
  const handoff = await tools.hf_handoff({ targetDir: target, status: "completed", summary: "Release qualification journey completed through handoff.", tests: ["node test-guard.mjs"], nextAction: "Proceed to final verification." });
  step("handoff", handoff.ok);

  const state = await new artifacts.ArtifactRepository(target).readState();
  for (const path of [".hyperflow/tasks.json", ".hyperflow/test-map.json", ".hyperflow/quality-report.json", ".hyperflow/release.md", ".hyperflow/rollback.md", ".hyperflow/ci/github-actions.yml"]) {
    await assertExists(join(target, path));
  }
  await assertExists(handoff.path);
  return `Journey ${steps.join(" → ")}; final phase ${state?.phase ?? "unknown"}; release artifacts and handoff present.`;
}

/**
 * The same journey, against a Python project.
 *
 * Everything the workflow does is stack-agnostic except three places, and
 * this journey exercises all three: the task graph names the files the
 * detected stack uses, the test command comes from the project's own test map,
 * and the ablation runs through the string fallback because a `.py` file has
 * no TypeScript syntax tree.
 */
async function pythonWorkflowJourney(): Promise<string> {
  const target = await fixture("python-workflow-project");
  await writeFixtureFiles(target, pythonFiles("release-python"));
  const init = await load<InitModule>("workflows/commands/init.js");
  const spec = await load<SpecModule>("workflows/commands/spec.js");
  const loadPrd = await load<LoadPrdModule>("workflows/commands/load-prd.js");
  const clarify = await load<ClarifyModule>("workflows/commands/clarify.js");
  const plan = await load<PlanModule>("workflows/commands/plan.js");
  const replan = await load<ReplanModule>("workflows/commands/replan.js");
  const tasks = await load<TasksModule>("workflows/commands/tasks.js");
  const testmap = await load<TestmapModule>("workflows/commands/testmap.js");
  const next = await load<NextModule>("workflows/commands/next.js");
  const implement = await load<ImplementModule>("workflows/commands/implement.js");
  const verify = await load<VerifyModule>("workflows/commands/verify.js");
  const ship = await load<ShipModule>("workflows/commands/ship.js");
  const tools = await load<Tools>("tools/index.js");
  const artifacts = await load<Artifacts>("core/artifacts/index.js");
  const steps: string[] = [];
  const step = (name: string, ok: boolean, detail = ""): void => {
    assert(ok, `python ${name} failed${detail === "" ? "" : `: ${detail}`}`);
    steps.push(name);
  };

  step("init", (await init.runInitCommand({ target, json: true })).ok);
  step("spec", (await spec.runSpecCommand({ target, text: "# Cart totals\n\n## Requirement\n- The cart total is the sum of the item prices.\n" })).ok);
  step("load-prd", (await loadPrd.runLoadPrdCommand({ target, path: "docs/prd.md" })).ok);
  const questionIds = (await readdir(join(target, ".hyperflow", "questions")).catch(() => [] as string[]))
    .map((entry) => /^(Q-\d{4})\.md$/.exec(entry)?.[1])
    .filter((id): id is string => id !== undefined);
  const answers = Object.fromEntries(questionIds.map((id) => [id, "Use Python with pytest for the release qualification."]));
  step(`clarify (${String(questionIds.length)} question(s))`, (await clarify.runClarifyCommand({ target, answers })).ok);
  step("plan --approve", (await plan.runPlanCommand({ target, approve: true })).ok);
  step("replan --approve", (await replan.runReplanCommand({ target, feedback: "Keep the Python qualification task small and fixture-driven.", approve: true })).ok);
  step("tasks", (await tasks.runTasksCommand({ target })).ok);
  step("testmap", (await testmap.runTestmapCommand({ target })).ok);
  await configurePythonCommands(target);

  const selected = await next.runNextCommand({ target });
  step("next", selected.ok && selected.task !== null, selected.reason);
  const taskId = selected.task?.id ?? "";
  const files = selected.task?.filesLikelyTouched ?? [];
  const modulePath = files[0] ?? "cart.py";
  const testPath = files[1] ?? "test_cart.py";
  assert(modulePath.endsWith(".py") && testPath.endsWith(".py"), `The task graph names files that are not Python files: ${files.join(", ")}.`);

  // The task graph decides where the code lives, so the fixture follows it.
  await writeProjectFile(target, modulePath, BROKEN_CART_MODULE);
  await writeProjectFile(target, testPath, pythonTest(modulePath));
  await writeProjectFile(target, "fuzz-harness.py", pythonHarness(modulePath));

  const begun = await implement.runImplementCommand({ target, taskId, action: "begin" });
  step("implement begin (red)", begun.ok, begun.message);
  await writeProjectFile(target, modulePath, WORKING_CART_MODULE);
  const attempt = await implement.runImplementCommand({ target, taskId, action: "attempt", changedFiles: [modulePath], summary: "Sum the item prices." });
  step("implement attempt (green)", attempt.ok, attempt.message);
  const completed = await implement.runImplementCommand({ target, taskId, action: "complete" });
  step("implement complete", completed.ok, completed.message);

  const fuzzRun = await tools.hf_run_fuzz({ targetDir: target, mode: "smoke", runs: 12, seed: 7, command: "python3 fuzz-harness.py" });
  step("fuzz smoke", fuzzRun.ok, fuzzRun.run.details ?? fuzzRun.run.status);
  const ablation = await tools.hf_run_ablation({ targetDir: target, target: "total", targetFile: modulePath, find: "total_value + item", replace: "total_value", command: "pytest -- " + testPath });
  step("ablation", ablation.ok, ablation.status);

  const verified = await verify.runVerifyCommand({ target });
  const failing = verified.verification.report.gates.filter((gate) => gate.required && gate.status !== "passed").map((gate) => `${gate.id}=${gate.status}: ${gate.details ?? ""}`);
  step("verify → VERIFIED", verified.ok && verified.kernel.phaseAfter === "VERIFIED", failing.join("; "));
  const shipped = await ship.runShipCommand({ target, confirmDirty: true });
  step("ship", shipped.ok, shipped.blockers.map((blocker) => `${blocker.code}: ${blocker.message}`).join("; "));
  const handoff = await tools.hf_handoff({ targetDir: target, status: "completed", summary: "Python release qualification journey completed through handoff.", tests: ["pytest"], nextAction: "Proceed to final verification." });
  step("handoff", handoff.ok);

  const state = await new artifacts.ArtifactRepository(target).readState();
  for (const path of [".hyperflow/tasks.json", ".hyperflow/test-map.json", ".hyperflow/quality-report.json", ".hyperflow/release.md", ".hyperflow/rollback.md", ".hyperflow/ci/github-actions.yml"]) {
    await assertExists(join(target, path));
  }
  await assertExists(handoff.path);
  // The generated CI must run this stack's own test command, not a JavaScript one.
  const ciText = await readFile(join(target, ".hyperflow", "ci", "github-actions.yml"), "utf8");
  assert(ciText.includes("pytest"), `The generated CI does not run the Python test command: ${ciText.slice(0, 300)}`);
  return `Python journey ${steps.join(" → ")}; final phase ${state?.phase ?? "unknown"}; ablation mode ${ablation.run.mode}; release artifacts, Python CI and handoff present.`;
}

/**
 * The Python stack has no built-in lint or typecheck command, so the project
 * configures the two it uses. This is the project's own configuration, written
 * into its test map exactly as a Python project would write it.
 */
async function configurePythonCommands(target: string): Promise<void> {
  const path = join(target, ".hyperflow", "test-map.json");
  const map = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
  map.lint = "python3 -c \"pass\"";
  map.typecheck = "python3 -c \"pass\"";
  await writeFile(path, `${JSON.stringify(map, null, 2)}\n`, "utf8");
}

async function writeProjectFile(target: string, relative: string, content: string): Promise<void> {
  const path = join(target, relative);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, "utf8");
}

const BROKEN_CART_MODULE = `def total(items):
    """Return the sum of the item prices."""
    return len(items)
`;

const WORKING_CART_MODULE = `def total(items):
    """Return the sum of the item prices."""
    total_value = 0
    for item in items:
        total_value = total_value + item
    return total_value
`;

/** A pytest file that loads the module by path, so any file name works. */
function pythonTest(modulePath: string): string {
  return `import importlib.util
from pathlib import Path

MODULE = Path(__file__).resolve().parents[1] / "${modulePath}"
spec = importlib.util.spec_from_file_location("cart_module", MODULE)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def test_total_sums_the_items():
    assert module.total([1, 2, 3]) == 6
`;
}

/** The fuzz harness receives the recorded case as a file and runs the target. */
function pythonHarness(modulePath: string): string {
  return `import importlib.util
import sys
from pathlib import Path

MODULE = Path(__file__).resolve().parent / "${modulePath}"
spec = importlib.util.spec_from_file_location("cart_module", MODULE)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

raw = Path(sys.argv[1]).read_text()
try:
    value = float(raw.strip())
except ValueError:
    sys.exit(0)
if module.total([value, 0.0]) != value:
    sys.exit(1)
`;
}

function pythonFiles(name: string): Record<string, string> {
  return {
    "pyproject.toml": `[project]\nname = "${name}"\nversion = "1.0.0"\ndependencies = ["pytest"]\n`,
    // The project already runs on GitHub Actions. The release qualification
    // never invents a provider: it is detected from the project.
    ".github/workflows/ci.yml": "name: existing\n",
    "docs/prd.md": "# Checkout Reliability\n\n## Goal\nProvide a reliable checkout workflow for cart totals.\n\n## Requirements\n- Calculate totals deterministically.\n- Return actionable errors for invalid input.\n\n## Acceptance Criteria\n- Unit tests cover totals.\n- CI runs lint, typecheck, and tests.\n"
  };
}

async function bugfixWorkflow(): Promise<string> {
  const target = await fixture("bugfix-workflow-project");
  await writeFixtureFiles(target, mvpFiles("release-bugfix"));
  await initFixture(target);
  const bugfix = await load<BugfixModule>("workflows/commands/bugfix.js");
  const result = await bugfix.runBugfixCommand({ target, description: "Calling src/login.ts with an expired token returns 500 instead of 401." });
  assert(result.ok && "bugSpec" in result, "Bugfix workflow did not start.");
  if (!("bugSpec" in result)) throw new Error("Bugfix workflow did not start.");
  assert(result.task.specIds.includes(result.bugSpec.id), "The fix task is not linked to the bug spec.");
  assert(!result.appCodeEditsAllowed, "Bugfix allowed application-code edits before a regression test was observed failing.");
  assert(result.blockers.some((blocker) => blocker.code === "REGRESSION_TEST_REQUIRED"), "Bugfix refusal does not name the missing regression test.");
  await assertExists(result.bugSpec.path);
  return `Bugfix created ${result.bugSpec.id} and ${result.task.id}, and withheld application-code edits pending the regression test.`;
}

async function refactorWorkflow(): Promise<string> {
  const target = await fixture("refactor-workflow-project");
  await writeFixtureFiles(target, mvpFiles("release-refactor"));
  await initFixture(target);
  const refactor = await load<RefactorModule>("workflows/commands/refactor.js");
  const withheld = await refactor.runRefactorCommand({ target, goal: "Extract src/cart.ts pricing logic without changing API behavior." });
  if (!("refactorSpec" in withheld)) throw new Error("Refactor workflow did not start.");
  assert(!withheld.appCodeEditsAllowed, "Refactor allowed edits before characterization tests were judged sufficient.");
  assert(withheld.blockers.some((blocker) => blocker.code === "CHARACTERIZATION_REQUIRED"), "Refactor refusal does not name the missing characterization tests.");
  await assertExists(withheld.evidencePath);
  return `Refactor created ${withheld.refactorSpec.id}, withheld edits pending characterization tests, and wrote behaviour-drift evidence.`;
}

async function shipQualityFixture(): Promise<string> {
  const target = await fixture("v02-quality-project");
  await writeFixtureFiles(target, { ...mvpFiles("release-quality"), ".github/workflows/ci.yml": "name: existing\n" });
  await initFixture(target);
  const testmap = await load<TestmapModule>("workflows/commands/testmap.js");
  const ship = await load<ShipModule>("workflows/commands/ship.js");
  const tools = await load<Tools>("tools/index.js");
  await testmap.runTestmapCommand({ target });

  const ci = await tools.hf_generate_ci({ targetDir: target });
  assert(ci.ok && ci.path !== null, `CI generation failed: ${ci.message}`);
  const workflow = await readFile(ci.path, "utf8");
  assert(workflow.includes("node test-guard.mjs") || workflow.includes("npm test"), "Generated CI does not run the project's configured test command.");
  assert(await readFile(join(target, ".github", "workflows", "ci.yml"), "utf8") === "name: existing\n", "CI generation modified the project's live CI.");

  const refused = await ship.runShipCommand({ target, confirmDirty: true });
  assert(!refused.ok, "Ship succeeded from a phase that cannot reach ship-ready.");
  assert(!existsSync(join(target, ".hyperflow", "release.md")), "A refused ship still wrote release notes.");
  return `CI derived ${String(ci.generation?.steps.length ?? 0)} step(s) into .hyperflow/ci/; ship refused from ${refused.phase ?? "a non-shippable phase"} without writing release artifacts.`;
}

async function advancedQualityFixture(): Promise<string> {
  const target = await fixture("v03-advanced-project");
  await writeFixtureFiles(target, {
    ...mvpFiles("release-advanced"),
    "src/guard.js": "export function guard(value) { return value === 'safe'; }\n",
    "test-guard.mjs": "import { guard } from './src/guard.js';\nif (!guard('safe')) throw new Error('expected safe');\nif (guard('unsafe')) throw new Error('expected unsafe rejection');\n"
  });
  await initFixture(target);
  const tools = await load<Tools>("tools/index.js");
  const ablate = await load<AblateModule>("workflows/commands/ablate.js");
  const sourceBeforeAblation = await readFile(join(target, "src", "guard.js"), "utf8");
  const fuzz = await tools.hf_run_fuzz({ targetDir: target, mode: "smoke", runs: 2, seed: 21, command: "node test-guard.mjs" });
  const ablation = await ablate.runAblateCommand({ target, ablationTarget: "guard-negative", targetFile: "src/guard.js", find: "value === 'safe'", replace: "true", command: "node test-guard.mjs" });
  const sourceAfterAblation = await readFile(join(target, "src", "guard.js"), "utf8");
  const drift = await tools.hf_detect_behavior_drift({ targetDir: target });
  const quality = await tools.hf_score_quality({ targetDir: target });
  assert(fuzz.ok, `Fuzz did not pass: ${fuzz.run.status}`);
  assert(ablation.ok, `Ablation did not detect sensitivity: ${ablation.ablation.status}`);
  assert(sourceAfterAblation === sourceBeforeAblation, "Ablation did not restore src/guard.js after the mutation run.");
  assert(drift.ok && drift.report.ok, `Behavior drift did not pass cleanly; unapproved changes=${String(drift.report.unapprovedChanges.length)}.`);
  await assertExists(join(target, fuzz.run.reproducibility.casesPath));
  await assertExists(ablation.ablation.path);
  await assertExists(drift.path);
  await assertExists(quality.path);
  return `Fuzz=${fuzz.run.status} (seed ${String(fuzz.run.reproducibility.seed)}), ablation=${ablation.ablation.status} with source restored, behaviorDrift=passed, quality=${String(quality.score.overall)}.`;
}

async function schedulerFixture(): Promise<string> {
  const target = await fixture("v10-scheduler-project");
  await writeFixtureFiles(target, { "package.json": JSON.stringify({ name: "release-scheduler", version: "1.0.0" }) });
  const schemas = await load<Schemas>("core/schemas/index.js");
  const artifacts = await load<Artifacts>("core/artifacts/index.js");
  const scheduler = await load<Scheduler>("core/scheduler.js");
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

async function workspaceFixture(): Promise<string> {
  const target = await fixture("v10-workspace-project");
  await writeFixtureFiles(target, {
    "package.json": JSON.stringify({ name: "release-workspace", devDependencies: { typescript: "5.0.0" } }),
    "src/index.ts": "export const ok = true;\n",
    "services/ml/pyproject.toml": "[project]\nname = \"ml\"\n",
    "services/ml/main.py": "print('ok')\n"
  });
  const workspace = await load<Workspace>("core/workspace.js");
  await workspace.registerWorkspaceRepository({ targetDir: target, name: "ml", path: "services/ml" });
  const stacks = await workspace.detectWorkspaceStacks({ targetDir: target });
  const names = stacks.repositories.map((entry) => `${entry.name}:${(entry.stack?.languages ?? []).join("/")}`);
  assert(stacks.repositories.length === 2, `Expected two repositories, found ${names.join(", ")}.`);
  const gates = await workspace.collectWorkspaceGates(target);
  assert(gates.report.repositories.length === 2, "The aggregate gate report does not list both repositories.");
  await assertExists(gates.path);
  return `Workspace detected ${names.join(", ")} and wrote the aggregate gate report into the primary repository.`;
}

async function toolRoutedDeployRefusal(): Promise<string> {
  const hooks = await load<HooksModule>("plugin/hooks.js");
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

async function uninstallLifecycle(): Promise<string> {
  const target = await fixture("uninstall-lifecycle");
  await writeFixtureFiles(target, { "package.json": JSON.stringify({ name: "uninstall-lifecycle", private: true }) });
  await linkPackageForInstall(target);
  const installer = await load<InstallModule>("installer/install.js");
  const uninstaller = await load<UninstallModule>("installer/uninstall.js");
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

async function approvalSurface(): Promise<string> {
  const toolRegistry = await load<ToolRegistryModule>("plugin/tool-registry.js");
  const names = toolRegistry.buildToolRegistry().map((tool) => tool.name);
  assert(names.includes("hf_request_approval"), "hf_request_approval is not registered.");
  assert(!names.includes("hf_resolve_approval"), "hf_resolve_approval must not be a model tool.");

  const hooks = await load<HooksModule>("plugin/hooks.js");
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
const GREEN_GUARD = "import { total } from './src/cart.js';\nif (total([1, 2, 3]) !== 6) throw new Error('cart total is wrong');\n";

function mvpFiles(name: string): Record<string, string> {
  return {
    "package.json": JSON.stringify({ name, version: "1.0.0", type: "module", scripts: { test: "node test-guard.mjs", lint: "node -e \"process.exit(0)\"", typecheck: "node -e \"process.exit(0)\"", coverage: "node -e \"process.exit(0)\"" }, devDependencies: { vitest: "^1.0.0", typescript: "^5.0.0", eslint: "^9.0.0" } }, null, 2),
    "src/cart.js": "export function total(items) { return items.reduce((sum, item) => sum + item, 0); }\n",
    "test-guard.mjs": GREEN_GUARD,
    "fuzz-harness.mjs": "import { readFileSync } from 'node:fs';\nimport { total } from './src/cart.js';\nconst value = Number(readFileSync(process.argv[2], 'utf8'));\nconst result = total([value, 0]);\nif (!Number.isNaN(value) && result !== value) process.exit(1);\n",
    "docs/prd.md": "# Checkout Reliability\n\n## Goal\nProvide a reliable checkout workflow for cart totals.\n\n## Requirements\n- Calculate totals deterministically.\n- Return actionable errors for invalid input.\n\n## Acceptance Criteria\n- Unit tests cover totals.\n- CI runs lint, typecheck, and tests.\n"
  };
}

async function fixture(name: string): Promise<string> {
  const path = join(fixtureRoot, name);
  await mkdir(path, { recursive: true });
  return path;
}

async function initFixture(target: string): Promise<void> {
  const init = await load<InitModule>("workflows/commands/init.js");
  const result = await init.runInitCommand({ target, json: true });
  assert(result.ok, `init failed for ${target}.`);
}

async function writeFixtureFiles(target: string, files: Record<string, string>): Promise<void> {
  await Promise.all(Object.entries(files).map(async ([relative, content]) => {
    const path = join(target, relative);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }));
}

async function snapshotDirectory(target: string): Promise<string> {
  const entries = await snapshotEntries(target, "");
  return JSON.stringify(entries.sort((left, right) => left.path.localeCompare(right.path)));
}

async function snapshotEntries(rootDir: string, relativeDir: string): Promise<Array<{ path: string; kind: "file"; content: string }>> {
  const currentDir = join(rootDir, relativeDir);
  const entries = await readdir(currentDir, { withFileTypes: true });
  const snapshots: Array<{ path: string; kind: "file"; content: string }> = [];
  for (const entry of entries) {
    const relativeEntry = join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      snapshots.push(...await snapshotEntries(rootDir, relativeEntry));
      continue;
    }
    if (entry.isFile()) snapshots.push({ path: relativeEntry, kind: "file", content: await readFile(join(rootDir, relativeEntry), "utf8") });
  }
  return snapshots;
}

async function clearMissingDependencies(target: string): Promise<void> {
  const testMapPath = join(target, ".hyperflow", "test-map.json");
  if (!existsSync(testMapPath)) return;
  const testMap = JSON.parse(await readFile(testMapPath, "utf8")) as Record<string, unknown>;
  await writeFile(testMapPath, `${JSON.stringify({ ...testMap, missingDependencies: [] }, null, 2)}\n`);
}

async function cli(args: readonly string[]): Promise<CommandResult> {
  return run(process.execPath, [cliPath, ...args], root);
}

async function run(command: string, args: readonly string[], cwd: string): Promise<CommandResult> {
  const started = Date.now();
  return new Promise((resolveResult, reject) => {
    const child = spawn(command, args, { cwd, env: process.env, windowsHide: true });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => resolveResult({ code: code ?? 1, stdout: Buffer.concat(stdout).toString("utf8"), stderr: Buffer.concat(stderr).toString("utf8"), durationMs: Date.now() - started }));
  });
}

function assertJsonOk(result: CommandResult, expected: boolean, label: string): void {
  const payload = parseJson(result.stdout) as { ok?: boolean };
  assert(payload.ok === expected, `${label} expected ok=${String(expected)} but got ${String(payload.ok)}. stdout=${result.stdout} stderr=${result.stderr}`);
  assert(expected ? result.code === 0 : result.code !== 0, `${label} exit code mismatch: ${String(result.code)}.`);
}

function assertExit(result: CommandResult, expected: number, label: string): void {
  assert(result.code === expected, `${label} exited ${String(result.code)}; stdout=${result.stdout}; stderr=${result.stderr}`);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`Failed to parse JSON output: ${errorMessage(error)}\n${text}`);
  }
}

async function assertExists(path: string): Promise<void> {
  await stat(path).catch((error: unknown) => {
    throw new Error(`Expected path to exist: ${path}; ${errorMessage(error)}`);
  });
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function printResult(result: CheckResult): void {
  if (jsonOutput) return;
  const color = colors[result.status];
  process.stdout.write(`${color}${result.status.toUpperCase()}${colors.reset} [${result.category}] ${result.name} (${formatDuration(result.durationMs)}) - ${result.details}\n`);
}

function renderEvidence(results: readonly CheckResult[], durationMs: number): string {
  const byCategory = new Map<string, CheckResult[]>();
  for (const result of results) byCategory.set(result.category, [...(byCategory.get(result.category) ?? []), result]);
  const lines = [
    "# Release Qualification Evidence",
    "",
    `Generated: ${new Date().toISOString()}`,
    `Duration: ${formatDuration(durationMs)}`,
    `Test counts: ${String(count(results, "pass"))} passed, ${String(count(results, "fail"))} failed, ${String(count(results, "skip"))} skipped, ${String(results.length)} total`,
    ""
  ];
  for (const [category, categoryResults] of byCategory) {
    lines.push(`## ${category}`, "");
    for (const result of categoryResults) lines.push(`- ${result.status.toUpperCase()} ${result.name} (${formatDuration(result.durationMs)}): ${result.details}`);
    lines.push("");
  }
  lines.push("## Skipped gates", "");
  const skipped = results.filter((result) => result.status === "skip");
  if (skipped.length === 0) lines.push("- None");
  for (const result of skipped) lines.push(`- ${result.name}: ${result.details}`);
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function hasFailures(results: readonly CheckResult[]): boolean {
  return results.some((result) => result.status === "fail");
}

function count(results: readonly CheckResult[], status: Status): number {
  return results.filter((result) => result.status === status).length;
}

function formatDuration(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(2)}s`;
}

function argumentValue(flag: string): string | null {
  const index = process.argv.indexOf(flag);
  const value = index === -1 ? undefined : process.argv[index + 1];
  return value === undefined || value.startsWith("--") ? null : value;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function findProjectRoot(start: string): string {
  let current = resolve(start);
  while (true) {
    if (existsSync(join(current, "package.json")) && existsSync(join(current, "src"))) return current;
    const parent = dirname(current);
    if (parent === current) throw new Error(`Could not locate project root from ${start}`);
    current = parent;
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(`release-check failed before evidence generation: ${errorMessage(error)}\n`);
  process.exitCode = 1;
});
