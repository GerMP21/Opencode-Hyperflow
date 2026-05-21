import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { z } from "zod";

import { ArtifactRepository, atomicWriteFile, atomicWriteJson } from "../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION, type Task } from "../core/schemas/index.js";

const GeneratedArtifactSchema = z.object({ path: z.string().min(1), kind: z.string().min(1) }).strict();

const CiGenerationSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  platform: z.literal("github-actions"),
  artifacts: z.array(GeneratedArtifactSchema),
  generatedAt: z.string().datetime({ offset: true })
}).strict();

export type CiGeneration = z.infer<typeof CiGenerationSchema>;

export interface GenerateCiOptions {
  targetDir: string;
}

export interface GenerateCiResult {
  ok: boolean;
  path: string;
  manifestPath: string;
  generation: CiGeneration;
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
  const workflowPath = join(root, ".github", "workflows", "hyperflow.yml");
  const manifestPath = join(root, ".hyperflow", "release", "ci-generation.json");
  await atomicWriteFile(workflowPath, githubActionsWorkflow());
  const generation = CiGenerationSchema.parse({ version: CURRENT_SCHEMA_VERSION, platform: "github-actions", artifacts: [{ path: ".github/workflows/hyperflow.yml", kind: "github-actions-workflow" }], generatedAt: new Date().toISOString() });
  await atomicWriteJson(manifestPath, generation);
  return { ok: true, path: workflowPath, manifestPath, generation };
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

function githubActionsWorkflow(): string {
  return `name: HyperFlow Quality Gates

on:
  pull_request:
  push:
    branches: [main]

jobs:
  quality:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npm run lint --if-present
      - run: npm run typecheck --if-present
      - run: npm test --if-present
      - run: npm run coverage --if-present
`;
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

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
