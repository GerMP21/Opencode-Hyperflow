import { mkdir, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { relativePosix } from "../core/paths.js";

import { z } from "zod";

import { ArtifactRepository, atomicWriteFile, atomicWriteJson } from "../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, type SpecFrontmatter, type Task } from "../core/schemas/index.js";
import { hf_run_tests, type TestRunResult } from "./testing.js";

const BddScenarioSchema = z.object({
  id: z.string().min(1),
  specId: z.string().regex(/^SPEC-\d{4}$/),
  title: z.string().min(1),
  given: z.string().min(1),
  when: z.string().min(1),
  then: z.string().min(1),
  source: z.string().min(1)
}).strict();

const BddSuiteSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  generatedAt: z.string().datetime({ offset: true }),
  scenarios: z.array(BddScenarioSchema),
  skippedSpecs: z.array(z.object({ specId: z.string().regex(/^SPEC-\d{4}$/), reason: z.string().min(1) }).strict())
}).strict();

export type BddScenario = z.infer<typeof BddScenarioSchema>;
export type BddSuite = z.infer<typeof BddSuiteSchema>;

export interface BddWriterOptions {
  targetDir: string;
  taskId?: string;
}

export interface BddWriterResult {
  ok: boolean;
  path: string;
  featurePath: string;
  suite: BddSuite;
  message: string;
}

export interface RunBddOptions {
  targetDir: string;
  command?: string | null;
}

export interface RunBddResult {
  ok: boolean;
  status: "passed" | "failed" | "setup-required" | "skipped";
  command: string | null;
  scenarios: number;
  result: TestRunResult | null;
  path: string | null;
  details: string;
}

export async function hf_write_bdd(options: BddWriterOptions): Promise<BddWriterResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const specs = await userObservableSpecs(root, repository, options.taskId);
  const scenarios = specs.flatMap(({ frontmatter }) => scenariosForSpec(frontmatter));
  const skippedSpecs = specs.filter(({ frontmatter }) => scenariosForSpec(frontmatter).length === 0).map(({ frontmatter }) => ({ specId: frontmatter.id, reason: "Spec is internal-only or has no user-observable acceptance criteria." }));
  const suite = BddSuiteSchema.parse({ version: CURRENT_SCHEMA_VERSION, generatedAt: new Date().toISOString(), scenarios, skippedSpecs });
  const directory = join(root, ".hyperflow", "bdd");
  await mkdir(directory, { recursive: true });
  const path = join(directory, "scenarios.json");
  const featurePath = join(directory, "scenarios.feature");
  await atomicWriteJson(path, suite);
  await atomicWriteFile(featurePath, renderFeature(suite));
  return { ok: true, path, featurePath, suite, message: scenarios.length === 0 ? "No user-observable BDD scenarios were generated." : `Generated ${scenarios.length} BDD scenario(s).` };
}

export async function hf_select_bdd(options: BddWriterOptions): Promise<BddWriterResult> {
  return hf_write_bdd(options);
}

export async function hf_run_bdd(options: RunBddOptions): Promise<RunBddResult> {
  const root = resolve(options.targetDir);
  const repository = new ArtifactRepository(root);
  const suite = await readBddSuite(root);
  const scenarios = suite?.scenarios.length ?? 0;
  if (scenarios === 0) return { ok: true, status: "skipped", command: null, scenarios: 0, result: null, path: null, details: "No user-observable BDD scenarios are required." };
  const testMap = await repository.readTestMap();
  const command = options.command ?? testMap?.bdd ?? null;
  if (command === null) return { ok: false, status: "setup-required", command: null, scenarios, result: null, path: null, details: "BDD scenarios exist, but no BDD command is configured in test-map.json." };
  const result = await hf_run_tests({ targetDir: root, command, logName: "bdd" });
  return { ok: result.ok, status: result.ok ? "passed" : "failed", command, scenarios, result, path: result.logPath, details: result.ok ? `BDD passed for ${scenarios} scenario(s).` : "BDD command failed." };
}

async function userObservableSpecs(root: string, repository: ArtifactRepository, taskId: string | undefined): Promise<Array<{ frontmatter: SpecFrontmatter; body: string }>> {
  const tasks = await repository.readTasks();
  const task = taskId === undefined ? null : tasks?.tasks.find((candidate) => candidate.id === taskId) ?? null;
  const specIds = task === null ? await specIdsFromDirectory(root) : task.specIds;
  const specs = await Promise.all(specIds.map((specId) => repository.readSpec(specId)));
  return specs.filter((spec): spec is { frontmatter: SpecFrontmatter; body: string } => spec !== null && isUserObservableSpec(spec.frontmatter, task));
}

function isUserObservableSpec(spec: SpecFrontmatter, task: Task | null): boolean {
  if (spec.type !== "feature" && spec.type !== "bugfix") return false;
  const text = [spec.title, ...spec.acceptance_criteria, ...spec.edge_cases, task?.title ?? "", task?.description ?? ""].join(" ");
  return !/internal-only|internal only|refactor only|implementation detail|developer-only|tooling only/i.test(text);
}

function scenariosForSpec(spec: SpecFrontmatter): BddScenario[] {
  return spec.acceptance_criteria.filter((criterion) => isUserObservableCriterion(criterion)).map((criterion, index) => BddScenarioSchema.parse({
    id: `${spec.id}-BDD-${String(index + 1).padStart(2, "0")}`,
    specId: spec.id,
    title: `${spec.title}: ${criterion}`,
    given: `the user is using ${spec.title}`,
    when: criterion.replace(/[.]$/, ""),
    then: criterion,
    source: `spec:${spec.id}:acceptance_criteria[${index}]`
  }));
}

function isUserObservableCriterion(criterion: string): boolean {
  return !/internal-only|internal only|private helper|implementation detail|refactor only|no user-visible|non-user-visible/i.test(criterion);
}

async function specIdsFromDirectory(root: string): Promise<string[]> {
  const directory = join(root, ".hyperflow", "specs");
  const files = await readdir(directory).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return [];
    throw error;
  });
  return files.filter((file) => /^SPEC-\d{4}\.md$/.test(file)).map((file) => file.replace(/\.md$/, ""));
}

async function readBddSuite(root: string): Promise<BddSuite | null> {
  const { readFile } = await import("node:fs/promises");
  const raw = await readFile(join(root, ".hyperflow", "bdd", "scenarios.json"), "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) return null;
    throw error;
  });
  return raw === null ? null : BddSuiteSchema.parse(JSON.parse(raw));
}

function renderFeature(suite: BddSuite): string {
  return [
    "Feature: HyperFlow user-observable behavior",
    "",
    `  # Generated ${suite.generatedAt}`,
    ...suite.scenarios.flatMap((scenario) => ["", `  @${scenario.specId} @${scenario.id}`, `  Scenario: ${scenario.title}`, `    Given ${scenario.given}`, `    When ${scenario.when}`, `    Then ${scenario.then}`]),
    suite.scenarios.length === 0 ? "\n  # No user-observable BDD scenarios required." : ""
  ].join("\n");
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

export function relativeBddEvidence(root: string, path: string | null): string | null {
  return path === null ? null : relativePosix(root, path);
}
