import { existsSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { assert, assertExists } from "./helpers.js";
import { BROKEN_CART_MODULE, WORKING_CART_MODULE, configurePythonCommands, initFixture, mvpFiles, pythonFiles, pythonHarness, pythonTest, writeProjectFile } from "./fixtures.js";
import type { Check, ReleaseContext } from "./types.js";
import type { AblateModule, Artifacts, BugfixModule, ClarifyModule, ImplementModule, InitModule, LoadPrdModule, NextModule, PlanModule, RefactorModule, ReplanModule, ShipModule, SpecModule, TasksModule, TestmapModule, Tools, VerifyModule } from "./modules.js";

async function mvpWorkflowJourney(ctx: ReleaseContext): Promise<string> {
  const target = await ctx.fixture("mvp-workflow-project");
  await ctx.writeFixtureFiles(target, { ...mvpFiles("release-mvp"), ".github/workflows/ci.yml": "name: existing\n" });
  const init = await ctx.load<InitModule>("workflows/commands/init.js");
  const spec = await ctx.load<SpecModule>("workflows/commands/spec.js");
  const loadPrd = await ctx.load<LoadPrdModule>("workflows/commands/load-prd.js");
  const clarify = await ctx.load<ClarifyModule>("workflows/commands/clarify.js");
  const plan = await ctx.load<PlanModule>("workflows/commands/plan.js");
  const replan = await ctx.load<ReplanModule>("workflows/commands/replan.js");
  const tasks = await ctx.load<TasksModule>("workflows/commands/tasks.js");
  const testmap = await ctx.load<TestmapModule>("workflows/commands/testmap.js");
  const next = await ctx.load<NextModule>("workflows/commands/next.js");
  const implement = await ctx.load<ImplementModule>("workflows/commands/implement.js");
  const verify = await ctx.load<VerifyModule>("workflows/commands/verify.js");
  const ship = await ctx.load<ShipModule>("workflows/commands/ship.js");
  const tools = await ctx.load<Tools>("tools/index.js");
  const artifacts = await ctx.load<Artifacts>("core/artifacts/index.js");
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
  step("plan --approve", (await plan.runPlanCommand({ target, approve: true, taskDependencies: await ctx.independentDependencies(target) })).ok);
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

async function pythonWorkflowJourney(ctx: ReleaseContext): Promise<string> {
  const target = await ctx.fixture("python-workflow-project");
  await ctx.writeFixtureFiles(target, pythonFiles("release-python"));
  const init = await ctx.load<InitModule>("workflows/commands/init.js");
  const spec = await ctx.load<SpecModule>("workflows/commands/spec.js");
  const loadPrd = await ctx.load<LoadPrdModule>("workflows/commands/load-prd.js");
  const clarify = await ctx.load<ClarifyModule>("workflows/commands/clarify.js");
  const plan = await ctx.load<PlanModule>("workflows/commands/plan.js");
  const replan = await ctx.load<ReplanModule>("workflows/commands/replan.js");
  const tasks = await ctx.load<TasksModule>("workflows/commands/tasks.js");
  const testmap = await ctx.load<TestmapModule>("workflows/commands/testmap.js");
  const next = await ctx.load<NextModule>("workflows/commands/next.js");
  const implement = await ctx.load<ImplementModule>("workflows/commands/implement.js");
  const verify = await ctx.load<VerifyModule>("workflows/commands/verify.js");
  const ship = await ctx.load<ShipModule>("workflows/commands/ship.js");
  const tools = await ctx.load<Tools>("tools/index.js");
  const artifacts = await ctx.load<Artifacts>("core/artifacts/index.js");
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
  step("plan --approve", (await plan.runPlanCommand({ target, approve: true, taskDependencies: await ctx.independentDependencies(target) })).ok);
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

async function bugfixWorkflow(ctx: ReleaseContext): Promise<string> {
  const target = await ctx.fixture("bugfix-workflow-project");
  await ctx.writeFixtureFiles(target, mvpFiles("release-bugfix"));
  await initFixture(ctx, target);
  const bugfix = await ctx.load<BugfixModule>("workflows/commands/bugfix.js");
  const result = await bugfix.runBugfixCommand({ target, description: "Calling src/login.ts with an expired token returns 500 instead of 401." });
  assert(result.ok && "bugSpec" in result, "Bugfix workflow did not start.");
  if (!("bugSpec" in result)) throw new Error("Bugfix workflow did not start.");
  assert(result.task.specIds.includes(result.bugSpec.id), "The fix task is not linked to the bug spec.");
  assert(!result.appCodeEditsAllowed, "Bugfix allowed application-code edits before a regression test was observed failing.");
  assert(result.blockers.some((blocker) => blocker.code === "REGRESSION_TEST_REQUIRED"), "Bugfix refusal does not name the missing regression test.");
  await assertExists(result.bugSpec.path);
  return `Bugfix created ${result.bugSpec.id} and ${result.task.id}, and withheld application-code edits pending the regression test.`;
}

async function refactorWorkflow(ctx: ReleaseContext): Promise<string> {
  const target = await ctx.fixture("refactor-workflow-project");
  await ctx.writeFixtureFiles(target, mvpFiles("release-refactor"));
  await initFixture(ctx, target);
  const refactor = await ctx.load<RefactorModule>("workflows/commands/refactor.js");
  const withheld = await refactor.runRefactorCommand({ target, goal: "Extract src/cart.ts pricing logic without changing API behavior." });
  if (!("refactorSpec" in withheld)) throw new Error("Refactor workflow did not start.");
  assert(!withheld.appCodeEditsAllowed, "Refactor allowed edits before characterization tests were judged sufficient.");
  assert(withheld.blockers.some((blocker) => blocker.code === "CHARACTERIZATION_REQUIRED"), "Refactor refusal does not name the missing characterization tests.");
  await assertExists(withheld.evidencePath);
  return `Refactor created ${withheld.refactorSpec.id}, withheld edits pending characterization tests, and wrote behaviour-drift evidence.`;
}

async function shipQualityFixture(ctx: ReleaseContext): Promise<string> {
  const target = await ctx.fixture("v02-quality-project");
  await ctx.writeFixtureFiles(target, { ...mvpFiles("release-quality"), ".github/workflows/ci.yml": "name: existing\n" });
  await initFixture(ctx, target);
  // This fixture exercises CI generation, not the journey: place the project at
  // the phase the test-map step belongs to instead of relying on a permissive
  // transition from an earlier phase.
  const artifacts = await ctx.load<Artifacts>("core/artifacts/index.js");
  const repository = new artifacts.ArtifactRepository(target);
  const state = await repository.readState();
  if (state !== null) await repository.writeState({ ...state, phase: "TASKS_READY" });
  const testmap = await ctx.load<TestmapModule>("workflows/commands/testmap.js");
  const ship = await ctx.load<ShipModule>("workflows/commands/ship.js");
  const tools = await ctx.load<Tools>("tools/index.js");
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

async function advancedQualityFixture(ctx: ReleaseContext): Promise<string> {

  const target = await ctx.fixture("v03-advanced-project");
  await ctx.writeFixtureFiles(target, {
    ...mvpFiles("release-advanced"),
    "src/guard.js": "export function guard(value) { return value === 'safe'; }\n",
    "test-guard.mjs": "import { guard } from './src/guard.js';\nif (!guard('safe')) throw new Error('expected safe');\nif (guard('unsafe')) throw new Error('expected unsafe rejection');\n"
  });
  await initFixture(ctx, target);
  const tools = await ctx.load<Tools>("tools/index.js");
  const ablate = await ctx.load<AblateModule>("workflows/commands/ablate.js");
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

export function workflowChecks(ctx: ReleaseContext): Check[] {
  return [
    { category: "MVP", name: "Workflow journey init → verify → ship → handoff", run: () => mvpWorkflowJourney(ctx) },
    { category: "MVP", name: "Python workflow journey init → verify → ship → handoff", run: () => pythonWorkflowJourney(ctx) },
    { category: "v0.2", name: "Bugfix workflow fixture", run: () => bugfixWorkflow(ctx) },
    { category: "v0.2", name: "Refactor workflow fixture", run: () => refactorWorkflow(ctx) },
    { category: "v0.2", name: "CI generation and ship refusal fixture", run: () => shipQualityFixture(ctx) },
    { category: "v0.3", name: "Fuzz ablation drift quality fixture", run: () => advancedQualityFixture(ctx) }
  ];
}