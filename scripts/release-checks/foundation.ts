import { existsSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { releaseCheckConfig } from "../release-check.config.js";
import { assert, assertExists, assertExit, assertJsonOk, clearMissingDependencies, parseJson } from "./helpers.js";
import { mvpFiles } from "./fixtures.js";
import type { Check, ReleaseContext } from "./types.js";
import { packedInstallResolvesAndLoads } from "./packed-install.js";
import type { AgentPostureModule, Migrations, Schemas, StackDetection } from "./modules.js";
import type { StackMatrixEntry } from "./types.js";

async function agentPosture(ctx: ReleaseContext): Promise<string> {
  const { root } = ctx;
  const posture = await ctx.load<AgentPostureModule>("installer/agent-posture.js");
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

async function packageBuild(ctx: ReleaseContext): Promise<string> {
  const { root, cliPath } = ctx;
  const result = await ctx.run("npm", ["run", "build"], root);
  assertExit(result, 0, "npm run build");
  await assertExists(cliPath);
  const generatedCli = await readFile(cliPath, "utf8");
  assert(!generatedCli.includes("../tools/"), "Generated dist/cli.js still contains root-relative ../tools imports after npm run build.");
  return "npm run build exited 0 and dist/cli.js exists with normalized generated imports.";
}

async function packagePackDryRun(ctx: ReleaseContext): Promise<string> {
  const { root } = ctx;
  const result = await ctx.run("npm", ["pack", "--dry-run", "--json"], root);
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

async function packageMetadata(ctx: ReleaseContext): Promise<string> {
  const { root } = ctx;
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

async function packageExports(ctx: ReleaseContext): Promise<string> {
  const { root } = ctx;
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

async function missingDependencyRefusal(ctx: ReleaseContext): Promise<string> {
  const target = await ctx.fixture("missing-dependency-install");
  await ctx.writeFixtureFiles(target, { "package.json": JSON.stringify({ name: "missing-dependency", private: true }, null, 2) });

  const refused = await ctx.cli(["install", "--target", target, "--json"]);
  assertJsonOk(refused, false, "install without the package dependency");
  assert(refused.stdout.includes("npm install --save-dev opencode-hyperflow"), "The refusal did not name the package command.");
  assert(!existsSync(join(target, ".opencode")), "The refused install wrote .opencode.");
  assert(!existsSync(join(target, "opencode.json")), "The refused install wrote the configuration.");
  assert(!existsSync(join(target, ".hyperflow")), "The refused install wrote .hyperflow.");

  const dryRun = await ctx.cli(["install", "--target", target, "--dry-run", "--json"]);
  assertJsonOk(dryRun, true, "dry run without the package dependency");
  assert(dryRun.stdout.includes("npm install --save-dev opencode-hyperflow"), "The dry run did not report the unresolved package.");
  assert(!existsSync(join(target, ".opencode")), "The dry run wrote .opencode.");

  const allowed = await ctx.cli(["install", "--target", target, "--json", "--allow-unresolved"]);
  assertJsonOk(allowed, true, "--allow-unresolved install");
  assert(existsSync(join(target, ".opencode", "plugins", "hyperflow", "index.js")), "--allow-unresolved did not write the plugin entry.");

  const doctor = await ctx.cli(["doctor", "--target", target, "--json"]);
  assertJsonOk(doctor, false, "doctor with an unresolved package");
  assert(doctor.stdout.includes("PLUGIN_PACKAGE_UNRESOLVED"), "Doctor did not fail on the unresolved package.");
  return "Install refused an unresolved package without writing, the dry run reported it and exited 0, and doctor failed while the package stayed absent.";
}

/** Makes the implementation package resolvable from a fixture's plugin dir. */

async function schemaMigrations(ctx: ReleaseContext): Promise<string> {
  const schemas = await ctx.load<Schemas>("core/schemas/index.js");
  const migrations = await ctx.load<Migrations>("core/schemas/migrations.js");
  const registered = migrations.registeredMigrations();
  assert(registered.length > 0, "No schema migrations are registered.");
  const migrated = migrations.migrateState(schemas.createInitialState("release-check"));
  assert(!migrated.recovered, "Valid current state unexpectedly recovered instead of migrating cleanly.");
  const recovered = migrations.migrateState({ version: 999 }, { recoverInvalid: true, projectName: "release-recovered" });
  assert(recovered.recovered && recovered.state.phase === "BLOCKED", "Invalid state recovery did not produce a blocked recovered state.");
  return `Registered migrations: ${String(registered.length)}; current state migrated; unsupported state recovered to BLOCKED.`;
}

async function installerMatrix(ctx: ReleaseContext): Promise<string> {
  const target = await ctx.fixture("empty-project");
  await ctx.writeFixtureFiles(target, { "package.json": JSON.stringify({ name: "release-installer", version: "1.0.0" }, null, 2) });
  await ctx.linkPackageForInstall(target);
  const beforeDryRun = await ctx.snapshotDirectory(target);
  const dryRun = await ctx.cli(["install", "--target", target, "--dry-run", "--json"]);
  assertJsonOk(dryRun, true, "installer dry-run");
  assert(await ctx.snapshotDirectory(target) === beforeDryRun, "Installer dry-run wrote into the project.");
  const install = await ctx.cli(["install", "--target", target, "--json"]);
  assertJsonOk(install, true, "installer install");
  const afterInstall = await ctx.snapshotDirectory(target);
  const reinstall = await ctx.cli(["install", "--target", target, "--json"]);
  assertJsonOk(reinstall, true, "installer reinstall");
  assert(await ctx.snapshotDirectory(target) === afterInstall, "Installer reinstall changed fixture contents unexpectedly.");

  // A user-modified managed file is a conflict: the installer refuses by default.
  const conflict = await ctx.fixture("conflicting-install-project");
  await ctx.writeFixtureFiles(conflict, {
    "package.json": JSON.stringify({ name: "release-conflict", version: "1.0.0" }, null, 2),
    ".opencode/agents/ablation-analyst.md": "# my own agent\n"
  });
  const conflictResult = await ctx.cli(["install", "--target", conflict, "--json"]);
  assertJsonOk(conflictResult, false, "installer conflict detection");
  assert(await readFile(join(conflict, ".opencode", "agents", "ablation-analyst.md"), "utf8") === "# my own agent\n", "Installer overwrote a user-modified agent without --force.");
  return "Installer dry-run wrote nothing, install and reinstall were idempotent, and a user-modified agent was refused and left intact.";
}

async function doctorMatrix(ctx: ReleaseContext): Promise<string> {
  const healthy = await ctx.fixture("existing-opencode-project");
  await ctx.writeFixtureFiles(healthy, { ...mvpFiles("doctor-healthy"), ".git/HEAD": "ref: refs/heads/main\n" });
  await ctx.linkPackageForInstall(healthy);
  assertJsonOk(await ctx.cli(["install", "--target", healthy, "--json"]), true, "healthy install");
  assertExit(await ctx.cli(["init", "--target", healthy, "--json"]), 0, "healthy init");
  await clearMissingDependencies(healthy);
  const healthyDoctor = await ctx.cli(["doctor", "--target", healthy, "--json"]);
  assertJsonOk(healthyDoctor, true, "healthy doctor");

  const corrupt = await ctx.fixture("corrupt-hyperflow-state");
  await ctx.writeFixtureFiles(corrupt, { "package.json": JSON.stringify({ name: "doctor-corrupt", version: "1.0.0" }, null, 2) });
  await ctx.linkPackageForInstall(corrupt);
  assertJsonOk(await ctx.cli(["install", "--target", corrupt, "--json"]), true, "corrupt install");
  await writeFile(join(corrupt, ".hyperflow", "state.json"), "{\"version\":1,\"phase\":\"NOT_A_PHASE\"}\n");
  const corruptDoctor = await ctx.cli(["doctor", "--target", corrupt, "--json"]);
  assertJsonOk(corruptDoctor, false, "corrupt doctor");
  assert(corruptDoctor.stdout.includes("CORRUPT_STATE"), "Corrupt doctor output did not identify corrupt state.");

  const partial = await ctx.fixture("partial-install-project");
  await ctx.writeFixtureFiles(partial, { "package.json": JSON.stringify({ name: "doctor-partial", version: "1.0.0" }, null, 2), ".hyperflow/specs/.gitkeep": "" });
  const partialDoctor = await ctx.cli(["doctor", "--target", partial, "--json"]);
  assertJsonOk(partialDoctor, false, "partial doctor");
  assert(partialDoctor.stdout.includes("PARTIAL_INSTALL"), "Partial doctor output did not identify partial install.");
  return "Doctor passed a healthy install and failed corrupt-state and partial-install fixtures with diagnostic codes.";
}

async function stackDetectionMatrix(ctx: ReleaseContext): Promise<string> {

  const detection = await ctx.load<StackDetection>("adapters/stack-detection.js");
  const entries = releaseCheckConfig.stackMatrix as readonly StackMatrixEntry[];
  const outcomes = await Promise.all(entries.map(async (entry) => {
    const target = await ctx.fixture(entry.directory);
    await ctx.writeFixtureFiles(target, entry.files);
    const stack = await detection.detectStack(target);
    for (const language of entry.expectedLanguages) assert(stack.languages.includes(language), `${entry.name} did not detect ${language}.`);
    for (const runner of entry.expectedTestRunners) assert(stack.testRunners.includes(runner), `${entry.name} did not detect ${runner}.`);
    if (entry.expectedLanguages.length === 0) assert(stack.languages.length === 0, `${entry.name} should not detect languages.`);
    if (entry.expectedTestRunners.length === 0) assert(stack.testRunners.length === 0, `${entry.name} should not detect test runners.`);
    return entry.name;
  }));
  return `Detected stack matrix entries: ${outcomes.join(", ")}.`;
}

export function foundationChecks(ctx: ReleaseContext): Check[] {
  return [
    { category: "Foundation", name: "Package build", run: () => packageBuild(ctx) },
    { category: "Foundation", name: "npm pack dry-run", run: () => packagePackDryRun(ctx) },
    { category: "Foundation", name: "Package metadata and release history", run: () => packageMetadata(ctx) },
    { category: "Foundation", name: "Package export map", run: () => packageExports(ctx) },
    { category: "Foundation", name: "Packed install resolves and loads", run: () => packedInstallResolvesAndLoads(ctx) },
    { category: "Foundation", name: "Missing dependency refusal", run: () => missingDependencyRefusal(ctx) },
    { category: "Foundation", name: "Schema migration registry", run: () => schemaMigrations(ctx) },
    { category: "Foundation", name: "Installer dry-run/install/reinstall/conflict detection", run: () => installerMatrix(ctx) },
    { category: "Foundation", name: "Doctor healthy/corrupt/partial states", run: () => doctorMatrix(ctx) },
    { category: "Foundation", name: "Agent permission posture", run: () => agentPosture(ctx) },
    { category: "Foundation", name: "Stack detection matrix", run: () => stackDetectionMatrix(ctx) }
  ];
}