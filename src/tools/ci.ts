import { readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

import { z } from "zod";

import { ArtifactRepository, atomicWriteFile, atomicWriteJson } from "../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, QualityGatesSchema, type QualityGate, type Task, type TestMap } from "../core/schemas/index.js";

/**
 * CI generation.
 *
 * The pipeline is derived, never templated: every step comes from the
 * project's own test map (install, lint, typecheck, unit, integration, build)
 * or from a gate the project configured (coverage, fuzz smoke, security, and
 * any other gate that names a command). A gate the project marks required
 * fails the build; any other gate runs as an advisory step. Nothing deploys,
 * publishes or tags — those stay instructions behind an approval.
 *
 * Output lives under `.hyperflow/ci/`, one file per detected provider. The
 * project's live CI directory is never written: adopting the generated file is
 * the user's decision.
 */

export type CiProvider = "github-actions" | "gitlab-ci";

const GeneratedArtifactSchema = z.object({ path: z.string().min(1), kind: z.string().min(1) }).strict();

const CiGenerationSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  platform: z.enum(["github-actions", "gitlab-ci"]),
  artifacts: z.array(GeneratedArtifactSchema),
  steps: z.array(z.object({ name: z.string().min(1), command: z.string().min(1), blocking: z.boolean(), source: z.string().min(1) }).strict()),
  /** Required gates that name no command, so no step could be derived for them. */
  unrunnableRequiredGates: z.array(z.string().min(1)),
  generatedAt: z.string().datetime({ offset: true })
}).strict();

export type CiGeneration = z.infer<typeof CiGenerationSchema>;

export interface CiStep {
  name: string;
  command: string;
  /** A blocking step fails the build; an advisory step reports and continues. */
  blocking: boolean;
  /** Where the command came from: a test-map field or a gate id. */
  source: string;
}

export interface GenerateCiOptions {
  targetDir: string;
}

export interface GenerateCiResult {
  ok: boolean;
  provider: CiProvider | null;
  path: string | null;
  manifestPath: string | null;
  generation: CiGeneration | null;
  message: string;
}

/** The CI providers the project already uses. None is invented. */
export async function detectCiProvider(root: string): Promise<CiProvider | null> {
  if (await exists(join(root, ".gitlab-ci.yml"))) return "gitlab-ci";
  if (await exists(join(root, ".github", "workflows"))) return "github-actions";
  return null;
}

/** The gate configuration: which gates are required and which name a command. */
export async function readGateConfiguration(root: string): Promise<QualityGate[]> {
  const raw = await readFile(join(root, ".hyperflow", "quality-gates.json"), "utf8").catch(() => null);
  if (raw === null) return [];
  try {
    return QualityGatesSchema.parse(JSON.parse(raw)).gates;
  } catch {
    return [];
  }
}

/** Gates whose step comes from a test-map field when the gate names no command. */
const GATE_TEST_MAP_FALLBACK: Readonly<Record<string, keyof TestMap>> = {
  coverageMinimum: "coverage",
  fuzzSmokePasses: "fuzz",
  bddPasses: "bdd"
};

/** Gates already represented by a base stage, so they never produce a duplicate step. */
const BASE_STAGE_GATES = new Set(["unitTestsPass", "typecheckPasses", "lintPasses"]);

/**
 * Derives the pipeline steps. Base stages come from the test map; gate steps
 * come from the gate configuration, with the test map as the fallback source
 * of a command. A required gate with no command anywhere is reported, not
 * papered over with an invented command.
 */
export function deriveCiSteps(
  testMap: TestMap | null,
  packageManager: string | null,
  gates: readonly QualityGate[]
): { steps: CiStep[]; unrunnableRequiredGates: string[] } {
  const required = (id: string, fallback: boolean): boolean => gates.find((gate) => gate.id === id)?.required ?? fallback;
  const steps: CiStep[] = [
    {
      name: "install",
      command: packageManager === "pnpm" ? "pnpm install --frozen-lockfile" : packageManager === "yarn" ? "yarn install --immutable" : "npm ci",
      blocking: true,
      source: "packageManager"
    }
  ];
  const base: Array<[string, keyof TestMap, string]> = [
    ["lint", "lint", "lintPasses"],
    ["typecheck", "typecheck", "typecheckPasses"],
    ["unit", "unit", "unitTestsPass"],
    ["integration", "integration", "unitTestsPass"]
  ];
  for (const [name, field, gateId] of base) {
    const command = testMap?.[field];
    if (typeof command === "string" && command.trim() !== "") steps.push({ name, command, blocking: required(gateId, true), source: `testMap.${field}` });
  }
  const build = testMap?.commands.build;
  if (build !== undefined && build.trim() !== "") steps.push({ name: "build", command: build, blocking: true, source: "testMap.commands.build" });

  const unrunnableRequiredGates: string[] = [];
  for (const gate of gates) {
    if (BASE_STAGE_GATES.has(gate.id)) continue;
    const fallbackField = GATE_TEST_MAP_FALLBACK[gate.id];
    const fallback = fallbackField === undefined ? null : testMap?.[fallbackField];
    const command = gate.command ?? (typeof fallback === "string" && fallback.trim() !== "" ? fallback : null);
    if (command === null) {
      if (gate.required && (gate.id in GATE_TEST_MAP_FALLBACK || gate.id === "securityReviewPasses")) unrunnableRequiredGates.push(gate.id);
      continue;
    }
    if (steps.some((step) => step.command === command)) continue;
    // Fuzz smoke is advisory unless the project made its gate required.
    steps.push({ name: gate.id, command, blocking: gate.required, source: gate.command === null ? `testMap.${String(fallbackField)}` : `gate.${gate.id}` });
  }
  return { steps, unrunnableRequiredGates };
}

/** Renders the derived steps for a provider. */
export function renderCi(provider: CiProvider, steps: readonly CiStep[], unrunnableRequiredGates: readonly string[] = []): string {
  const notes = unrunnableRequiredGates.map((id) => `# ${id} is required but names no command; configure one in .hyperflow/quality-gates.json.`);
  if (provider === "gitlab-ci") {
    const blocking = steps.filter((step) => step.blocking);
    const advisory = steps.filter((step) => !step.blocking);
    return [
      "# Generated by HyperFlow from the detected stack and the configured gates. No job deploys or publishes.",
      ...notes,
      "stages:",
      "  - quality",
      "",
      "quality:",
      "  stage: quality",
      "  script:",
      ...blocking.map((step) => `    - ${step.command}`),
      ...(advisory.length === 0
        ? []
        : ["", "advisory:", "  stage: quality", "  allow_failure: true", "  script:", ...advisory.map((step) => `    - ${step.command}`)]),
      ""
    ].join("\n");
  }

  return [
    "# Generated by HyperFlow from the detected stack and the configured gates. No job deploys or publishes.",
    ...notes,
    "name: HyperFlow Quality Gates",
    "",
    "on:",
    "  pull_request:",
    "  push:",
    "    branches: [main]",
    "",
    "jobs:",
    "  quality:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - uses: actions/checkout@v4",
    "      - uses: actions/setup-node@v4",
    "        with:",
    "          node-version: 20",
    ...steps.flatMap((step) => [
      `      - name: ${step.name}`,
      ...(step.blocking ? [] : ["        continue-on-error: true"]),
      `        run: ${step.command}`
    ]),
    ""
  ].join("\n");
}

/** Generates the CI file for the detected provider under `.hyperflow/ci/`. */
export async function writeCiConfiguration(root: string, provider: CiProvider): Promise<{ path: string; generation: CiGeneration }> {
  const repository = new ArtifactRepository(root);
  const [testMap, state, gates] = await Promise.all([repository.readTestMap(), repository.readState(), readGateConfiguration(root)]);
  const { steps, unrunnableRequiredGates } = deriveCiSteps(testMap, state?.project.packageManager ?? null, gates);
  const path = join(root, ".hyperflow", "ci", `${provider}.yml`);
  await atomicWriteFile(path, renderCi(provider, steps, unrunnableRequiredGates));
  const generation = CiGenerationSchema.parse({
    version: CURRENT_SCHEMA_VERSION,
    platform: provider,
    artifacts: [{ path: `.hyperflow/ci/${provider}.yml`, kind: `${provider}-workflow` }],
    steps,
    unrunnableRequiredGates,
    generatedAt: new Date().toISOString()
  });
  return { path, generation };
}

export interface GenerateReleaseNotesOptions {
  targetDir: string;
  version?: string;
}

export interface GenerateReleaseNotesResult {
  ok: boolean;
  path: string;
  rollbackPath: string;
  observabilityPath: string;
  notes: string;
}

export async function hf_generate_ci(options: GenerateCiOptions): Promise<GenerateCiResult> {
  const root = resolve(options.targetDir);
  const provider = await detectCiProvider(root);
  if (provider === null) {
    return {
      ok: false,
      provider: null,
      path: null,
      manifestPath: null,
      generation: null,
      message: "No CI provider is detected (no .github/workflows/ and no .gitlab-ci.yml), so none is invented. Add the provider's configuration first."
    };
  }
  const { path, generation } = await writeCiConfiguration(root, provider);
  const manifestPath = join(root, ".hyperflow", "release", "ci-generation.json");
  await atomicWriteJson(manifestPath, generation);
  return { ok: true, provider, path, manifestPath, generation, message: `Generated ${generation.artifacts[0]?.path ?? path} with ${String(generation.steps.length)} derived step(s).` };
}

export async function hf_generate_release_notes(options: GenerateReleaseNotesOptions): Promise<GenerateReleaseNotesResult> {
  const root = resolve(options.targetDir);
  const version = options.version ?? await packageVersion(root);
  const repository = new ArtifactRepository(root);
  const tasks = await repository.readTasks();
  const completed = tasks?.tasks.filter((task) => task.status === "passed" || task.status === "completed") ?? [];
  const notes = renderReleaseNotes(version, completed);
  const releaseDir = join(root, ".hyperflow", "release");
  const path = join(releaseDir, "release-notes.md");
  const rollbackPath = join(releaseDir, "rollback.md");
  const observabilityPath = join(releaseDir, "observability-checklist.md");
  await atomicWriteFile(path, notes);
  await atomicWriteFile(rollbackPath, renderRollback(version));
  await atomicWriteFile(observabilityPath, renderObservabilityChecklist());
  return { ok: true, path, rollbackPath, observabilityPath, notes };
}

async function packageVersion(root: string): Promise<string> {
  const raw = await readFile(join(root, "package.json"), "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) return null;
    throw error;
  });
  if (raw === null) return "unversioned";
  const parsed = JSON.parse(raw) as { version?: unknown };
  return typeof parsed.version === "string" && parsed.version.trim() !== "" ? parsed.version : "unversioned";
}

function renderReleaseNotes(version: string, completed: readonly Task[]): string {
  return [
    `# Release ${version}`,
    "",
    `Generated: ${new Date().toISOString()}`,
    "",
    "## Changes",
    "",
    ...(completed.length === 0 ? ["- No completed HyperFlow tasks are recorded for this release."] : completed.map((task) => `- ${task.id}: ${task.title} (${task.specIds.join(", ") || "no spec"})`)),
    "",
    "## Required gates",
    "",
    "- Tests must pass before deployment.",
    "- Coverage must pass or be explicitly configured before deployment.",
    "- Mandatory security audit must pass for auth/payment/tenant/file/secret/network paths."
  ].join("\n");
}

function renderRollback(version: string): string {
  return ["# Rollback Plan", "", `Release: ${version}`, "", "1. Stop rollout; do not run production deployment from HyperFlow.", "2. Revert the release commit or redeploy the previous known-good artifact.", "3. Restore database/application backups if a migration was applied externally.", "4. Rerun HyperFlow verification before attempting a new release."].join("\n");
}

function renderObservabilityChecklist(): string {
  return ["# Observability Checklist", "", "- Confirm error-rate dashboards are available.", "- Confirm latency and saturation dashboards are available.", "- Confirm logs include release/version identifiers.", "- Confirm alert routing and rollback owner before deployment."].join("\n");
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
