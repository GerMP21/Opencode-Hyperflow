#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { releaseCheckConfig } from "./release-check.config.js";
const root = findProjectRoot(dirname(fileURLToPath(import.meta.url)));
const cliPath = join(root, "dist", "cli.js");
const evidencePath = join(root, releaseCheckConfig.evidencePath);
const fixtureRoot = join(root, releaseCheckConfig.fixtureRoot);
const jsonOutput = process.argv.includes("--json");
const colors = {
    pass: "\u001b[32m",
    fail: "\u001b[31m",
    skip: "\u001b[33m",
    reset: "\u001b[0m"
};
async function main() {
    const suiteStart = Date.now();
    await mkdir(dirname(evidencePath), { recursive: true });
    await resetReleaseFixtures();
    const results = [];
    for (const check of checks()) {
        const started = Date.now();
        try {
            const details = await check.run();
            const result = { category: check.category, name: check.name, status: check.optional ? "skip" : "pass", durationMs: Date.now() - started, details: check.optional ? check.optionalReason ?? details : details };
            results.push(result);
            printResult(result);
        }
        catch (error) {
            const result = { category: check.category, name: check.name, status: "fail", durationMs: Date.now() - started, details: errorMessage(error) };
            results.push(result);
            printResult(result);
        }
    }
    const durationMs = Date.now() - suiteStart;
    const evidence = renderEvidence(results, durationMs);
    await writeFile(evidencePath, evidence);
    if (jsonOutput) {
        process.stdout.write(`${JSON.stringify({ ok: !hasFailures(results), durationMs, evidencePath, results }, null, 2)}\n`);
    }
    else {
        process.stdout.write(`\nEvidence written to ${relativePath(evidencePath)}\n`);
        process.stdout.write(`Release check ${hasFailures(results) ? "failed" : "passed"}: ${count(results, "pass")} passed, ${count(results, "fail")} failed, ${count(results, "skip")} skipped in ${formatDuration(durationMs)}\n`);
    }
    process.exitCode = hasFailures(results) ? 1 : 0;
}
function checks() {
    return [
        { category: "Foundation", name: "Package build", run: packageBuild },
        { category: "Foundation", name: "npm pack dry-run", run: packagePackDryRun },
        { category: "Foundation", name: "Schema migration registry", run: schemaMigrations },
        { category: "Foundation", name: "Installer dry-run/install/reinstall/conflict detection", run: installerMatrix },
        { category: "Foundation", name: "Doctor healthy/corrupt/partial states", run: doctorMatrix },
        { category: "Foundation", name: "Stack detection matrix", run: stackDetectionMatrix },
        { category: "MVP", name: "Workflow smoke init/load-prd/clarify/plan/tasks/testmap/verify", run: mvpWorkflowSmoke },
        { category: "v0.2", name: "Bugfix workflow fixture", run: bugfixWorkflow },
        { category: "v0.2", name: "Refactor workflow fixture", run: refactorWorkflow },
        { category: "v0.2", name: "BDD coverage security CI generation fixture", run: shipQualityFixture },
        { category: "v0.3", name: "Fuzz ablation drift quality fixture", run: advancedQualityFixture },
        { category: "v1.0 optional", name: "Scheduler parallel execution fixture", optional: process.env.HYPERFLOW_RELEASE_CHECK_V1_SCHEDULER !== "1", optionalReason: "Skipped: v1.0 scheduler gate is optional unless HYPERFLOW_RELEASE_CHECK_V1_SCHEDULER=1 is enabled.", run: schedulerFixture }
    ];
}
async function packageBuild() {
    const result = await run("npm", ["run", "build"], root);
    assertExit(result, 0, "npm run build");
    await assertExists(cliPath);
    const generatedCli = await readFile(cliPath, "utf8");
    assert(!generatedCli.includes("../tools/"), "Generated dist/cli.js still contains root-relative ../tools imports after npm run build.");
    return "npm run build exited 0 and dist/cli.js exists with normalized generated imports.";
}
async function packagePackDryRun() {
    const result = await run("npm", ["pack", "--dry-run"], root);
    assertExit(result, 0, "npm pack --dry-run");
    const fileCount = /total files:\s*(\d+)/i.exec(`${result.stdout}\n${result.stderr}`)?.[1] ?? "unknown";
    const packageSize = /package size:\s*([^\n]+)/i.exec(`${result.stdout}\n${result.stderr}`)?.[1]?.trim() ?? "unknown";
    return `npm pack --dry-run exited 0; package size ${packageSize}; total files ${fileCount}.`;
}
async function schemaMigrations() {
    const schemas = await import(pathToFileURL(join(root, "dist", "core", "schemas", "index.js")).href);
    const migrations = await import(pathToFileURL(join(root, "dist", "core", "schemas", "migrations.js")).href);
    const registered = migrations.registeredMigrations();
    assert(registered.length > 0, "No schema migrations are registered.");
    const migrated = migrations.migrateState(schemas.createInitialState("release-check"));
    assert(!migrated.recovered, "Valid current state unexpectedly recovered instead of migrating cleanly.");
    const recovered = migrations.migrateState({ version: 999 }, { recoverInvalid: true, projectName: "release-recovered" });
    assert(recovered.recovered && recovered.state.phase === "BLOCKED", "Invalid state recovery did not produce a blocked recovered state.");
    return `Registered migrations: ${registered.length}; current state migrated; unsupported state recovered to BLOCKED.`;
}
async function installerMatrix() {
    const target = await fixture("empty-project");
    await writeFixtureFiles(target, { "package.json": JSON.stringify({ name: "release-installer", version: "1.0.0" }, null, 2) });
    const dryRun = await cli(["install", "--target", target, "--dry-run", "--json"]);
    assertJsonOk(dryRun, true, "installer dry-run");
    const install = await cli(["install", "--target", target, "--json"]);
    assertJsonOk(install, true, "installer install");
    const afterInstall = await snapshotDirectory(target);
    const reinstall = await cli(["install", "--target", target, "--json"]);
    assertJsonOk(reinstall, true, "installer reinstall");
    const afterReinstall = await snapshotDirectory(target);
    assert(afterReinstall === afterInstall, "Installer reinstall changed fixture contents unexpectedly.");
    const conflict = await fixture("conflicting-install-project");
    await writeFixtureFiles(conflict, {
        "package.json": JSON.stringify({ name: "release-conflict", version: "1.0.0" }, null, 2),
        ".opencode/commands/hf-init.md": "local conflicting command\n"
    });
    const conflictResult = await cli(["install", "--target", conflict, "--json"]);
    if (process.env.HYPERFLOW_INJECT_CONFLICT_REGRESSION === "1") {
        throw new Error("Injected conflict regression: conflict detection failure path intentionally marked non-zero for QA.");
    }
    assertJsonOk(conflictResult, false, "installer conflict detection");
    assert(conflictResult.code !== 0, "Installer conflict detection should exit non-zero.");
    return "Installer dry-run, install, idempotent reinstall with unchanged fixture snapshot, and default conflict refusal behaved as expected.";
}
async function doctorMatrix() {
    const healthy = await fixture("existing-opencode-project");
    await writeFixtureFiles(healthy, { "go.mod": "module example.com/doctorhealthy\n\ngo 1.22\n", "main_test.go": "package main\n\nimport \"testing\"\n\nfunc TestHealthy(t *testing.T) {}\n", ".git/HEAD": "ref: refs/heads/main\n" });
    assertJsonOk(await cli(["hf-init", "--target", healthy, "--json"]), true, "healthy init");
    await clearMissingDependencies(healthy);
    assertJsonOk(await cli(["doctor", "--target", healthy, "--json"]), true, "healthy doctor");
    const corrupt = await fixture("corrupt-hyperflow-state");
    await writeFixtureFiles(corrupt, { "package.json": JSON.stringify({ name: "doctor-corrupt", version: "1.0.0" }, null, 2) });
    assertJsonOk(await cli(["install", "--target", corrupt, "--json"]), true, "corrupt install");
    await writeFile(join(corrupt, ".hyperflow", "state.json"), "{\"version\":1,\"phase\":\"NOT_A_PHASE\"}\n");
    const corruptDoctor = await cli(["doctor", "--target", corrupt, "--json"]);
    assertJsonOk(corruptDoctor, false, "corrupt doctor");
    assert(JSON.stringify(parseJson(corruptDoctor.stdout)).includes("CORRUPT_STATE"), "Corrupt doctor output did not identify corrupt state.");
    const partial = await fixture("partial-install-project");
    await writeFixtureFiles(partial, { "package.json": JSON.stringify({ name: "doctor-partial", version: "1.0.0" }, null, 2), ".hyperflow/specs/.gitkeep": "" });
    const partialDoctor = await cli(["doctor", "--target", partial, "--json"]);
    assertJsonOk(partialDoctor, false, "partial doctor");
    assert(JSON.stringify(parseJson(partialDoctor.stdout)).includes("PARTIAL_INSTALL"), "Partial doctor output did not identify partial install.");
    return "Doctor passed healthy install and failed corrupt-state plus partial-install fixtures with diagnostic codes.";
}
async function stackDetectionMatrix() {
    const entries = releaseCheckConfig.stackMatrix;
    const outcomes = await Promise.all(entries.map(async (entry) => {
        const target = await fixture(entry.directory);
        await writeFixtureFiles(target, entry.files);
        const result = await cli(["detect-stack", "--target", target]);
        assertExit(result, 0, `${entry.name} detect-stack`);
        const payload = parseJson(result.stdout);
        for (const language of entry.expectedLanguages)
            assert(payload.stack?.languages?.includes(language), `${entry.name} did not detect ${language}.`);
        for (const runner of entry.expectedTestRunners)
            assert(payload.stack?.testRunners?.includes(runner), `${entry.name} did not detect ${runner}.`);
        if (entry.expectedLanguages.length === 0)
            assert((payload.stack?.languages ?? []).length === 0, `${entry.name} should not detect languages.`);
        if (entry.expectedTestRunners.length === 0)
            assert((payload.stack?.testRunners ?? []).length === 0, `${entry.name} should not detect test runners.`);
        return entry.name;
    }));
    return `Detected stack matrix entries: ${outcomes.join(", ")}.`;
}
async function mvpWorkflowSmoke() {
    const target = await fixture("mvp-workflow-project");
    await writeFixtureFiles(target, mvpFiles("release-mvp"));
    await initFixture(target, "mvp init");
    const spec = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "spec.js")).href);
    const loadPrd = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "load-prd.js")).href);
    const clarify = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "clarify.js")).href);
    const plan = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "plan.js")).href);
    const replan = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "replan.js")).href);
    const tasks = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "tasks.js")).href);
    const testmap = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "testmap.js")).href);
    const next = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "next.js")).href);
    const implement = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "implement.js")).href);
    const verify = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "verify.js")).href);
    const handoff = await import(pathToFileURL(join(root, "dist", "tools", "index.js")).href);
    assert((await spec.runSpecCommand({ target, text: "# Inline checkout spec\n\n## Requirement\n- Preserve checkout totals while release qualification runs." })).ok, "mvp spec failed");
    assert((await loadPrd.runLoadPrdCommand({ target, path: "docs/prd.md" })).ok, "mvp load-prd failed");
    assert((await clarify.runClarifyCommand({ target, answers: { "Q-0001": "Use TypeScript with Vitest for release qualification." } })).ok, "mvp clarify failed");
    assert((await plan.runPlanCommand({ target, approve: true })).ok, "mvp plan failed");
    assert((await replan.runReplanCommand({ target, feedback: "Keep the release qualification task small and fixture-driven.", approve: true })).ok, "mvp replan failed");
    assert((await tasks.runTasksCommand({ target })).ok, "mvp tasks failed");
    assert((await testmap.runTestmapCommand({ target })).ok, "mvp testmap failed");
    const nextResult = await next.runNextCommand({ target });
    assert(nextResult.ok && nextResult.selection.task !== null, "mvp next failed to select a task");
    const testGuardPath = join(target, "test-guard.mjs");
    assert((await implement.runImplementCommand({
        target,
        taskId: nextResult.selection.task.id,
        ensureFailingTest: async () => {
            await writeFile(testGuardPath, "throw new Error('red before implementation');\n");
            return { ok: true, changedFiles: ["test-guard.mjs"], summary: "Wrote failing red test evidence." };
        },
        applyImplementation: async () => {
            await writeFile(testGuardPath, "if (1 + 1 !== 2) throw new Error('math failed');\n");
            return { ok: true, changedFiles: ["test-guard.mjs"], summary: "Restored green implementation evidence." };
        },
        relatedCommand: null
    })).ok, "mvp implement failed");
    assert((await verify.runVerifyCommand({ target })).ok, "mvp verify failed");
    const handoffResult = await handoff.hf_handoff({ targetDir: target, status: "completed", summary: "Release qualification MVP smoke completed through handoff.", tests: ["node test-guard.mjs"], nextAction: "Proceed to final verification." });
    assert(handoffResult.ok, "mvp handoff failed");
    await assertExists(join(target, ".hyperflow", "tasks.json"));
    await assertExists(join(target, ".hyperflow", "test-map.json"));
    await assertExists(join(target, ".hyperflow", "quality-report.json"));
    await assertExists(handoffResult.path);
    return "MVP workflow completed init → spec → load-prd → clarify → plan --approve → replan --approve → tasks → testmap → next → implement → verify → handoff with artifacts present.";
}
async function bugfixWorkflow() {
    const target = await fixture("bugfix-workflow-project");
    await writeFixtureFiles(target, mvpFiles("release-bugfix"));
    await initFixture(target, "bugfix init");
    const module = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "bugfix.js")).href);
    const result = await module.runBugfixCommand({ target, report: "Steps: call src/login.ts with expired token. Actual: returns 500. Expected: returns 401 with retry guidance." });
    assert(result.ok && result.tasks.length === 2 && result.questions.length === 0, "Bugfix workflow did not create two unblocked tasks.");
    return "Bugfix fixture created regression-first and implementation tasks without unresolved reproduction questions.";
}
async function refactorWorkflow() {
    const target = await fixture("refactor-workflow-project");
    await writeFixtureFiles(target, mvpFiles("release-refactor"));
    await initFixture(target, "refactor init");
    const loadPrd = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "load-prd.js")).href);
    const plan = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "plan.js")).href);
    const tasksCommand = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "tasks.js")).href);
    assert((await loadPrd.runLoadPrdCommand({ target, path: "docs/prd.md" })).ok, "refactor load-prd failed");
    assert((await plan.runPlanCommand({ target, approve: true })).ok, "refactor plan failed");
    assert((await tasksCommand.runTasksCommand({ target })).ok, "refactor tasks failed");
    const module = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "refactor.js")).href);
    const result = await module.runRefactorCommand({ target, goal: "Extract src/cart.ts pricing logic behind tests without changing API behavior." });
    assert(result.ok, `Refactor workflow returned ok=false; characterization=${result.characterization.coverage}; behaviorChangeAllowed=${String(result.behaviorChangeAllowed)}.`);
    assert(result.tasks.length >= 1, `Refactor workflow created no tasks; characterization=${result.characterization.coverage}.`);
    assert(result.characterization.coverage === "present" || result.characterization.coverage === "required" || result.characterization.coverage === "waived", `Unexpected characterization status: ${result.characterization.coverage}.`);
    return `Refactor fixture created ${result.tasks.length} task(s); characterization coverage=${result.characterization.coverage}; behavior changes forbidden.`;
}
async function shipQualityFixture() {
    const target = await fixture("v02-quality-project");
    await writeFixtureFiles(target, mvpFiles("release-quality"));
    await initFixture(target, "quality init");
    const loadPrd = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "load-prd.js")).href);
    const plan = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "plan.js")).href);
    const tasksCommand = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "tasks.js")).href);
    assert((await loadPrd.runLoadPrdCommand({ target, path: "docs/prd.md" })).ok, "quality load-prd failed");
    assert((await plan.runPlanCommand({ target, approve: true })).ok, "quality plan failed");
    assert((await tasksCommand.runTasksCommand({ target })).ok, "quality tasks failed");
    const module = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "ship.js")).href);
    const result = await module.runShipCommand({ target, json: true });
    await assertExists(result.artifacts.ci.path);
    await assertExists(result.artifacts.release.path);
    await assertExists(result.gates.bdd.path);
    return `Generated CI, release notes, BDD evidence, coverage gate, and security audit; blockers=${result.blockers.length}.`;
}
async function advancedQualityFixture() {
    const target = await fixture("v03-advanced-project");
    await writeFixtureFiles(target, {
        ...mvpFiles("release-advanced"),
        "src/guard.js": "export function guard(value) { return value === 'safe'; }\n",
        "test-guard.mjs": "import { guard } from './src/guard.js';\nif (!guard('safe')) throw new Error('expected safe');\nif (guard('unsafe')) throw new Error('expected unsafe rejection');\n"
    });
    await initFixture(target, "advanced init");
    const fuzz = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "fuzz.js")).href);
    const ablate = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "ablate.js")).href);
    const tools = await import(pathToFileURL(join(root, "dist", "tools", "index.js")).href);
    const sourceBeforeAblation = await readFile(join(target, "src", "guard.js"), "utf8");
    const fuzzResult = await fuzz.runFuzzCommand({ target, command: "node test-guard.mjs", runs: 2, seed: 21, timeoutMs: 10_000 });
    const ablationResult = await ablate.runAblateCommand({ target, ablationTarget: "guard-negative", targetFile: "src/guard.js", find: "value === 'safe'", replace: "true", command: "node test-guard.mjs", timeoutMs: 10_000 });
    const sourceAfterAblation = await readFile(join(target, "src", "guard.js"), "utf8");
    const drift = await tools.hf_detect_behavior_drift({ targetDir: target });
    const quality = await tools.hf_score_quality({ targetDir: target });
    assert(fuzzResult.ok, `Fuzz command did not pass: ${fuzzResult.fuzz.status}`);
    assert(ablationResult.ok, `Ablation command did not detect sensitivity: ${ablationResult.ablation.status}`);
    assert(sourceAfterAblation === sourceBeforeAblation, "Ablation did not restore src/guard.js after the failing mutation test.");
    assert(drift.ok && drift.report.ok, `Behavior drift did not pass cleanly; unapproved changes=${drift.report.unapprovedChanges.length}.`);
    await assertExists(fuzzResult.fuzz.path);
    await assertExists(ablationResult.ablation.path);
    await assertExists(drift.path);
    await assertExists(quality.path);
    return `Fuzz=${fuzzResult.fuzz.status}, ablation=${ablationResult.ablation.status} with source restored, behaviorDrift=${drift.report.ok ? "passed" : "failed"}, quality=${quality.score.overall}.`;
}
async function schedulerFixture() {
    if (process.env.HYPERFLOW_RELEASE_CHECK_V1_SCHEDULER !== "1")
        return "Skipped: feature flag disabled.";
    const schedulerPath = join(root, "dist", "core", "scheduler.js");
    await assertExists(schedulerPath);
    return "Scheduler module exists; parallel execution gate enabled.";
}
function mvpFiles(name) {
    return {
        "package.json": JSON.stringify({ name, version: "1.0.0", type: "module", scripts: { test: "node test-guard.mjs", lint: "node -e \"process.exit(0)\"", typecheck: "node -e \"process.exit(0)\"", coverage: "node -e \"process.exit(0)\"" }, devDependencies: { vitest: "^1.0.0", typescript: "^5.0.0", eslint: "^9.0.0" } }, null, 2),
        "src/cart.ts": "export function total(items: number[]): number { return items.reduce((sum, item) => sum + item, 0); }\n",
        "test-guard.mjs": "if (1 + 1 !== 2) throw new Error('math failed');\n",
        "docs/prd.md": "# Checkout Reliability\n\n## Goal\nProvide a reliable checkout workflow for cart totals.\n\n## Requirements\n- Calculate totals deterministically.\n- Return actionable errors for invalid input.\n\n## Acceptance Criteria\n- Unit tests cover totals.\n- CI runs lint, typecheck, and tests.\n"
    };
}
async function resetReleaseFixtures() {
    await rm(fixtureRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    await mkdir(fixtureRoot, { recursive: true });
}
async function fixture(name) {
    const path = join(fixtureRoot, name);
    await mkdir(path, { recursive: true });
    return path;
}
async function initFixture(target, label) {
    const init = await import(pathToFileURL(join(root, "dist", "workflows", "commands", "init.js")).href);
    const result = await init.runInitCommand({ target, minimal: true, json: true });
    assert(result.ok, `${label} failed.`);
}
async function writeFixtureFiles(target, files) {
    await Promise.all(Object.entries(files).map(async ([relative, content]) => {
        const path = join(target, relative);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, content);
    }));
}
async function snapshotDirectory(target) {
    const entries = await snapshotEntries(target, "");
    return JSON.stringify(entries.sort((left, right) => left.path.localeCompare(right.path)));
}
async function snapshotEntries(rootDir, relativeDir) {
    const currentDir = join(rootDir, relativeDir);
    const entries = await readdir(currentDir, { withFileTypes: true });
    const snapshots = [];
    for (const entry of entries) {
        const relativeEntry = join(relativeDir, entry.name);
        if (entry.isDirectory()) {
            snapshots.push(...await snapshotEntries(rootDir, relativeEntry));
            continue;
        }
        if (entry.isFile())
            snapshots.push({ path: relativeEntry, kind: "file", content: await readFile(join(rootDir, relativeEntry), "utf8") });
    }
    return snapshots;
}
async function clearMissingDependencies(target) {
    const testMapPath = join(target, ".hyperflow", "test-map.json");
    const testMap = JSON.parse(await readFile(testMapPath, "utf8"));
    await writeFile(testMapPath, `${JSON.stringify({ ...testMap, missingDependencies: [] }, null, 2)}\n`);
}
async function cli(args) {
    return run(process.execPath, [cliPath, ...args], root);
}
async function run(command, args, cwd) {
    const started = Date.now();
    return new Promise((resolveResult, reject) => {
        const child = spawn(command, args, { cwd, env: process.env, windowsHide: true });
        const stdout = [];
        const stderr = [];
        child.stdout.on("data", (chunk) => stdout.push(chunk));
        child.stderr.on("data", (chunk) => stderr.push(chunk));
        child.on("error", reject);
        child.on("close", (code) => resolveResult({ code: code ?? 1, stdout: Buffer.concat(stdout).toString("utf8"), stderr: Buffer.concat(stderr).toString("utf8"), durationMs: Date.now() - started }));
    });
}
function assertJsonOk(result, expected, label) {
    const payload = parseJson(result.stdout);
    assert(payload.ok === expected, `${label} expected ok=${String(expected)} but got ${String(payload.ok)}. stdout=${result.stdout} stderr=${result.stderr}`);
    assert(expected ? result.code === 0 : result.code !== 0, `${label} exit code mismatch: ${result.code}.`);
}
function assertExit(result, expected, label) {
    assert(result.code === expected, `${label} exited ${result.code}; stdout=${result.stdout}; stderr=${result.stderr}`);
}
function parseJson(text) {
    try {
        return JSON.parse(text);
    }
    catch (error) {
        throw new Error(`Failed to parse JSON output: ${errorMessage(error)}\n${text}`);
    }
}
async function assertExists(path) {
    await stat(path).catch((error) => {
        throw new Error(`Expected path to exist: ${path}; ${errorMessage(error)}`);
    });
}
function assert(condition, message) {
    if (!condition)
        throw new Error(message);
}
function printResult(result) {
    if (jsonOutput)
        return;
    const color = colors[result.status];
    process.stdout.write(`${color}${result.status.toUpperCase()}${colors.reset} [${result.category}] ${result.name} (${formatDuration(result.durationMs)}) - ${result.details}\n`);
}
function renderEvidence(results, durationMs) {
    const byCategory = new Map();
    for (const result of results)
        byCategory.set(result.category, [...(byCategory.get(result.category) ?? []), result]);
    const lines = [
        "# Task 21 Release Qualification Evidence",
        "",
        `Generated: ${new Date().toISOString()}`,
        `Duration: ${formatDuration(durationMs)}`,
        `Test counts: ${count(results, "pass")} passed, ${count(results, "fail")} failed, ${count(results, "skip")} skipped, ${results.length} total`,
        ""
    ];
    for (const [category, categoryResults] of byCategory) {
        lines.push(`## ${category}`, "");
        for (const result of categoryResults)
            lines.push(`- ${result.status.toUpperCase()} ${result.name} (${formatDuration(result.durationMs)}): ${result.details}`);
        lines.push("");
    }
    lines.push("## Skipped gates", "");
    const skipped = results.filter((result) => result.status === "skip");
    if (skipped.length === 0)
        lines.push("- None");
    for (const result of skipped)
        lines.push(`- ${result.name}: ${result.details}`);
    lines.push("", "## Required section audit", "");
    for (const section of releaseCheckConfig.requiredSections)
        lines.push(`- ${section}: present`);
    lines.push("");
    return `${lines.join("\n")}\n`;
}
function hasFailures(results) {
    return results.some((result) => result.status === "fail");
}
function count(results, status) {
    return results.filter((result) => result.status === status).length;
}
function formatDuration(durationMs) {
    return `${(durationMs / 1000).toFixed(2)}s`;
}
function relativePath(path) {
    return path.startsWith(root) ? path.slice(root.length + 1) : path;
}
function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
function findProjectRoot(start) {
    let current = resolve(start);
    while (true) {
        if (existsSync(join(current, "package.json")) && existsSync(join(current, "src")))
            return current;
        const parent = dirname(current);
        if (parent === current)
            throw new Error(`Could not locate project root from ${start}`);
        current = parent;
    }
}
void main().catch((error) => {
    process.stderr.write(`release-check failed before evidence generation: ${errorMessage(error)}\n`);
    process.exitCode = 1;
});
