import { readdir, readFile, stat } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { z } from "zod";

import { detectStack, type StackDetection } from "../adapters/stack-detection.js";
import { ArtifactRepository, atomicWriteJson } from "./artifacts/index.js";
import { QualityGatesSchema, type QualityGate, type Task } from "./schemas/index.js";

/**
 * The workspace manifest is the single source of truth for which repositories
 * belong to a project. The root repository is always registered, even when a
 * manifest written by hand omits it: single-repository projects therefore keep
 * working with no manifest at all.
 */

export const WORKSPACE_MANIFEST_VERSION = 1;
export const ROOT_REPOSITORY_NAME = "root";
export const WORKSPACE_MANIFEST_FILE = "workspace.json";

export const WorkspaceStackSchema = z
  .object({
    status: z.enum(["detected", "unknown"]),
    languages: z.array(z.string().min(1)),
    frameworks: z.array(z.string().min(1)),
    packageManager: z.string().min(1).nullable(),
    testRunners: z.array(z.string().min(1)),
    buildTools: z.array(z.string().min(1)),
    missingDependencies: z.array(z.string().min(1)),
    evidence: z.array(z.string().min(1)),
    /**
     * Packages the repository's own workspace layout declares. They belong to
     * this repository's detection; they are never separate registrations.
     */
    packages: z.array(z.string().min(1)).optional()
  })
  .strict();
export type WorkspaceStack = z.infer<typeof WorkspaceStackSchema>;

export const WorkspaceRepositorySchema = z
  .object({
    name: z.string().min(1),
    path: z.string().min(1),
    role: z.enum(["primary", "secondary"]).default("secondary"),
    stack: WorkspaceStackSchema.nullable().default(null)
  })
  .strict();
export type WorkspaceRepository = z.infer<typeof WorkspaceRepositorySchema>;

export const WorkspaceManifestSchema = z
  .object({
    version: z.literal(WORKSPACE_MANIFEST_VERSION),
    repositories: z.array(WorkspaceRepositorySchema)
  })
  .strict();
export type WorkspaceManifest = z.infer<typeof WorkspaceManifestSchema>;
export type WorkspaceManifestInput = z.input<typeof WorkspaceManifestSchema>;

export interface ResolvedWorkspaceRepository extends WorkspaceRepository {
  /** Absolute path the repository resolves to. */
  absolutePath: string;
}

export interface ResolvedWorkspace {
  rootDir: string;
  repositories: ResolvedWorkspaceRepository[];
  root: ResolvedWorkspaceRepository;
  primary: ResolvedWorkspaceRepository;
}

export interface RegisterRepositoryOptions {
  targetDir: string;
  name: string;
  path: string;
  role?: WorkspaceRepository["role"];
  stack?: WorkspaceStack | null;
}

export interface RegisterRepositoryResult {
  manifest: WorkspaceManifest;
  repository: ResolvedWorkspaceRepository;
}

export interface MigrateWorkspaceOptions {
  targetDir: string;
}

export interface MigrateWorkspaceResult {
  created: boolean;
  path: string;
  manifest: WorkspaceManifest;
}

export interface DetectWorkspaceStacksOptions {
  targetDir: string;
  workspace?: ResolvedWorkspace;
}

export interface WorkspaceRepositoryStack {
  name: string;
  path: string;
  role: WorkspaceRepository["role"];
  stack: WorkspaceStack | null;
  /** Present when this repository's detection failed; the others are unaffected. */
  error?: string;
}

export interface WorkspaceStackReport {
  version: 1;
  repositories: WorkspaceRepositoryStack[];
}

export interface WorkspaceGateSummary {
  passed: number;
  failed: number;
  pending: number;
  skipped: number;
  setupRequired: number;
}

export interface WorkspaceRepositoryGates {
  repository: string;
  path: string;
  role: WorkspaceRepository["role"];
  gates: QualityGate[];
  summary: WorkspaceGateSummary;
  /** Where the repository's own gate evidence lives, when it recorded any. */
  evidencePath?: string | null;
}

export interface WorkspaceGateReport {
  version: 1;
  primaryRepository: string;
  repositories: WorkspaceRepositoryGates[];
  summary: WorkspaceGateSummary;
}

export function workspaceManifestPath(rootDir: string): string {
  return join(resolve(rootDir), ".hyperflow", WORKSPACE_MANIFEST_FILE);
}

/**
 * Reads the manifest and normalises it. A missing manifest is not an error: it
 * means the project is a single-repository workspace whose root is implicit.
 */
export async function readWorkspaceManifest(rootDir: string): Promise<WorkspaceManifest> {
  const root = resolve(rootDir);
  try {
    const raw = await readFile(workspaceManifestPath(root), "utf8");
    return normalizeManifest(root, JSON.parse(raw) as unknown, { ensureRoot: true });
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return defaultManifest(root);
    }

    throw error;
  }
}

export async function writeWorkspaceManifest(
  rootDir: string,
  manifest: WorkspaceManifestInput
): Promise<WorkspaceManifest> {
  const root = resolve(rootDir);
  const normalized = normalizeManifest(root, manifest, { ensureRoot: true });
  await atomicWriteJson(workspaceManifestPath(root), normalized);
  return normalized;
}

export async function loadWorkspace(
  rootDir: string,
  manifest?: WorkspaceManifestInput
): Promise<ResolvedWorkspace> {
  const root = resolve(rootDir);
  const resolvedManifest =
    manifest === undefined
      ? await readWorkspaceManifest(root)
      : normalizeManifest(root, manifest, { ensureRoot: true });
  const repositories: ResolvedWorkspaceRepository[] = resolvedManifest.repositories.map((repository) => ({
    ...repository,
    absolutePath: resolve(root, repository.path)
  }));
  const rootRepository = repositories.find((repository) => isSamePath(repository.absolutePath, root));

  if (rootRepository === undefined) {
    throw new Error(`Workspace manifest does not register the project root: ${root}`);
  }

  const primary = repositories.find((repository) => repository.role === "primary") ?? rootRepository;
  return { rootDir: root, repositories, root: rootRepository, primary };
}

export function findRepositoryByName(
  workspace: ResolvedWorkspace,
  name: string
): ResolvedWorkspaceRepository | undefined {
  return workspace.repositories.find((repository) => repository.name === name);
}

export function findRepositoryByPath(
  workspace: ResolvedWorkspace,
  path: string
): ResolvedWorkspaceRepository | undefined {
  const candidate = resolve(workspace.rootDir, path);
  return workspace.repositories.find((repository) => isSamePath(repository.absolutePath, candidate));
}

/** The repository whose boundary contains `path`, or null when it is outside all of them. */
export function findRepositoryContainingPath(
  workspace: ResolvedWorkspace,
  path: string
): ResolvedWorkspaceRepository | undefined {
  const candidate = resolve(workspace.rootDir, path);
  return workspace.repositories.find((repository) => isPathInside(repository.absolutePath, candidate));
}

export function isPathInsideWorkspace(workspace: ResolvedWorkspace, path: string): boolean {
  return findRepositoryContainingPath(workspace, path) !== undefined;
}

export function describeWorkspaceBoundary(workspace: ResolvedWorkspace): string {
  return workspace.repositories
    .map((repository) => `${repository.name} (${repository.absolutePath})`)
    .join(", ");
}

/**
 * Resolves a task's repository binding. A task that names no repository is
 * explicitly assigned the primary repository rather than left unbound; an
 * unknown name resolves to null and is refused by the caller.
 */
export function repositoryForTask(
  workspace: ResolvedWorkspace,
  task: Pick<Task, "repo">
): ResolvedWorkspaceRepository | null {
  if (task.repo === null || task.repo === undefined) {
    return workspace.primary;
  }

  return findRepositoryByName(workspace, task.repo) ?? null;
}

export interface UnknownTaskRepository {
  taskId: string;
  repository: string;
}

export function findUnknownTaskRepositories(
  workspace: ResolvedWorkspace,
  tasks: readonly Pick<Task, "id" | "repo">[]
): UnknownTaskRepository[] {
  const registered = new Set(workspace.repositories.map((repository) => repository.name));
  return tasks
    .filter((task) => task.repo !== null && task.repo !== undefined && !registered.has(task.repo))
    .map((task) => ({ taskId: task.id, repository: task.repo ?? "" }));
}

/**
 * Registers a repository. Duplicate paths and duplicate names are refused so
 * the manifest can be treated as a set, not a log.
 */
export async function registerWorkspaceRepository(
  options: RegisterRepositoryOptions
): Promise<RegisterRepositoryResult> {
  const root = resolve(options.targetDir);
  const manifest = await readWorkspaceManifest(root);
  const absolutePath = resolve(root, options.path);
  const duplicatePath = manifest.repositories.find((repository) =>
    isSamePath(resolve(root, repository.path), absolutePath)
  );
  if (duplicatePath !== undefined) {
    throw new Error(
      `Workspace repository already registered: ${duplicatePath.name} (${duplicatePath.path})`
    );
  }
  if (manifest.repositories.some((repository) => repository.name === options.name)) {
    throw new Error(`Workspace repository name already registered: ${options.name}`);
  }

  const role =
    options.role ??
    (manifest.repositories.some((repository) => repository.role === "primary") ? "secondary" : "primary");
  const repository: WorkspaceRepository = {
    name: options.name,
    path: toStoredPath(root, absolutePath),
    role,
    stack: options.stack ?? null
  };
  const next = await writeWorkspaceManifest(root, {
    version: WORKSPACE_MANIFEST_VERSION,
    repositories: [...manifest.repositories, repository]
  });
  const resolved = (await loadWorkspace(root, next)).repositories.find(
    (candidate) => candidate.name === repository.name
  );
  if (resolved === undefined) {
    throw new Error(`Registered repository could not be resolved: ${repository.name}`);
  }

  return { manifest: next, repository: resolved };
}

/**
 * Migrates an existing single-repository project to the workspace manifest.
 * Only `.hyperflow/workspace.json` is written; state, artifacts and gates are
 * read-only during the migration.
 */
export async function migrateWorkspace(options: MigrateWorkspaceOptions): Promise<MigrateWorkspaceResult> {
  const root = resolve(options.targetDir);
  const path = workspaceManifestPath(root);

  if (await fileExists(path)) {
    return { created: false, path, manifest: await readWorkspaceManifest(root) };
  }

  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  const name = state?.project.name.trim() || basename(root) || ROOT_REPOSITORY_NAME;
  const manifest = normalizeManifest(
    root,
    {
      version: WORKSPACE_MANIFEST_VERSION,
      repositories: [{ name, path: ".", role: "primary", stack: null }]
    },
    { ensureRoot: true }
  );
  await atomicWriteJson(path, manifest);
  return { created: true, path, manifest };
}

export const hf_migrate_workspace = migrateWorkspace;

/** Detects the stack for each registered repository, separately. */
export async function detectWorkspaceStacks(
  options: DetectWorkspaceStacksOptions
): Promise<WorkspaceStackReport> {
  const workspace = options.workspace ?? (await loadWorkspace(options.targetDir));
  // One repository that cannot be read must not discard the others; the
  // failure is reported on its own entry instead.
  const repositories = await Promise.all(
    workspace.repositories.map(async (repository) => {
      try {
        return {
          name: repository.name,
          path: repository.path,
          role: repository.role,
          stack: {
            ...toWorkspaceStack(await detectStack(repository.absolutePath)),
            packages: await detectWorkspacePackages(repository.absolutePath)
          }
        };
      } catch (error) {
        return {
          name: repository.name,
          path: repository.path,
          role: repository.role,
          stack: null,
          error: error instanceof Error ? error.message : String(error)
        };
      }
    })
  );

  return {
    version: 1,
    repositories: repositories.sort((left, right) => left.name.localeCompare(right.name))
  };
}

/**
 * Rolls per-repository gate results into one aggregate report. Every gate stays
 * attributed to the repository that produced it; nothing is merged into a
 * single project-wide verdict.
 */
export function aggregateWorkspaceGates(
  workspace: ResolvedWorkspace,
  gatesByRepository: Readonly<Record<string, readonly QualityGate[]>>
): WorkspaceGateReport {
  const repositories = [...workspace.repositories]
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((repository) => {
      const gates = [...(gatesByRepository[repository.name] ?? [])].sort((left, right) =>
        left.id.localeCompare(right.id)
      );
      return {
        repository: repository.name,
        path: repository.path,
        role: repository.role,
        gates,
        summary: summarizeGates(gates)
      };
    });

  return {
    version: 1,
    primaryRepository: workspace.primary.name,
    repositories,
    summary: repositories.reduce(
      (total, repository) => addSummaries(total, repository.summary),
      emptySummary()
    )
  };
}

/** The aggregate report lives in the primary repository, whichever repository that is. */
export async function writeWorkspaceGateReport(
  workspace: ResolvedWorkspace,
  report: WorkspaceGateReport
): Promise<string> {
  const path = join(workspace.primary.absolutePath, ".hyperflow", "verification", "workspace-gates.json");
  await atomicWriteJson(path, report);
  return path;
}

export interface CollectWorkspaceGatesResult {
  report: WorkspaceGateReport;
  path: string;
}

/**
 * Reads each registered repository's own gate record, where that repository's
 * verification wrote it, and writes the roll-up into the primary repository.
 * A repository that recorded no gates is still listed, with an empty summary,
 * so its absence from the verdict is visible rather than silent.
 */
export async function collectWorkspaceGates(rootDir: string): Promise<CollectWorkspaceGatesResult> {
  const workspace = await loadWorkspace(rootDir);
  const gatesByRepository: Record<string, QualityGate[]> = {};
  const evidence = new Map<string, string>();
  for (const repository of workspace.repositories) {
    const path = join(repository.absolutePath, ".hyperflow", "quality-gates.json");
    if (!(await fileExists(path))) continue;
    const record = QualityGatesSchema.parse(JSON.parse(await readFile(path, "utf8")));
    gatesByRepository[repository.name] = record.gates;
    evidence.set(repository.name, path);
  }
  const aggregate = aggregateWorkspaceGates(workspace, gatesByRepository);
  const report: WorkspaceGateReport = {
    ...aggregate,
    repositories: aggregate.repositories.map((entry) => ({ ...entry, evidencePath: evidence.get(entry.repository) ?? null }))
  };
  return { report, path: await writeWorkspaceGateReport(workspace, report) };
}

function defaultManifest(_rootDir: string): WorkspaceManifest {
  return {
    version: WORKSPACE_MANIFEST_VERSION,
    repositories: [
      {
        name: ROOT_REPOSITORY_NAME,
        path: ".",
        role: "primary",
        stack: null
      }
    ]
  };
}

function normalizeManifest(
  rootDir: string,
  input: unknown,
  options: { ensureRoot: boolean }
): WorkspaceManifest {
  const parsed = WorkspaceManifestSchema.parse(input);
  const repositories = parsed.repositories.map((repository) => ({ ...repository }));
  const seenNames = new Set<string>();
  const seenPaths = new Map<string, string>();

  for (const repository of repositories) {
    if (seenNames.has(repository.name)) {
      throw new Error(`Duplicate workspace repository name: ${repository.name}`);
    }
    seenNames.add(repository.name);

    const absolutePath = resolve(rootDir, repository.path);
    const duplicate = seenPaths.get(absolutePath);
    if (duplicate !== undefined) {
      throw new Error(
        `Duplicate workspace repository path: ${repository.path} (already registered as ${duplicate})`
      );
    }
    seenPaths.set(absolutePath, repository.name);
  }

  let rootRepository = repositories.find((repository) =>
    isSamePath(resolve(rootDir, repository.path), rootDir)
  );

  if (options.ensureRoot && rootRepository === undefined) {
    const name = uniqueName(seenNames, ROOT_REPOSITORY_NAME);
    rootRepository = { name, path: ".", role: "secondary", stack: null };
    repositories.unshift(rootRepository);
    seenNames.add(name);
  }

  const primaryCount = repositories.filter((repository) => repository.role === "primary").length;
  if (primaryCount === 0 && rootRepository !== undefined) {
    rootRepository.role = "primary";
  } else if (primaryCount > 1) {
    throw new Error(
      `Workspace manifest must designate exactly one primary repository; found ${String(primaryCount)}`
    );
  }

  return { version: WORKSPACE_MANIFEST_VERSION, repositories };
}

function uniqueName(existing: ReadonlySet<string>, candidate: string): string {
  if (!existing.has(candidate)) {
    return candidate;
  }

  let index = 2;
  while (existing.has(`${candidate}-${String(index)}`)) {
    index += 1;
  }
  return `${candidate}-${String(index)}`;
}

function toStoredPath(rootDir: string, absolutePath: string): string {
  if (isSamePath(rootDir, absolutePath)) {
    return ".";
  }

  const rel = relative(rootDir, absolutePath);
  if (rel !== "" && !rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel)) {
    return rel.split(sep).join("/");
  }

  return absolutePath;
}

/**
 * Lists the packages a repository's own workspace layout declares, from the
 * package.json "workspaces" field or pnpm-workspace.yaml. Only the two pattern
 * shapes in common use are expanded — an exact directory and a trailing
 * "/*" — and only directories that hold a package.json count, so a pattern
 * that matches nothing reports nothing rather than guessing.
 */
async function detectWorkspacePackages(repositoryDir: string): Promise<string[]> {
  const patterns: string[] = [];
  try {
    const manifest = JSON.parse(await readFile(join(repositoryDir, "package.json"), "utf8")) as { workspaces?: unknown };
    const declared = Array.isArray(manifest.workspaces)
      ? manifest.workspaces
      : typeof manifest.workspaces === "object" && manifest.workspaces !== null && "packages" in manifest.workspaces
        ? (manifest.workspaces as { packages?: unknown }).packages
        : [];
    if (Array.isArray(declared)) patterns.push(...declared.filter((entry): entry is string => typeof entry === "string"));
  } catch {
    // No package.json, or not JSON: no npm-style workspace layout.
  }
  try {
    const yaml = await readFile(join(repositoryDir, "pnpm-workspace.yaml"), "utf8");
    for (const match of yaml.matchAll(/^\s*-\s*["']?([^"'#\n]+?)["']?\s*$/gm)) {
      if (match[1] !== undefined) patterns.push(match[1].trim());
    }
  } catch {
    // No pnpm workspace file.
  }

  const packages = new Set<string>();
  for (const pattern of patterns) {
    if (pattern.startsWith("!")) continue;
    const trimmed = pattern.replace(/\/+$/, "");
    const candidates = trimmed.endsWith("/*")
      ? await listDirectories(join(repositoryDir, trimmed.slice(0, -2))).then((names) =>
          names.map((name) => `${trimmed.slice(0, -2)}/${name}`)
        )
      : [trimmed];
    for (const candidate of candidates) {
      if (await fileExists(join(repositoryDir, candidate, "package.json"))) packages.add(candidate);
    }
  }
  return [...packages].sort();
}

async function listDirectories(directory: string): Promise<string[]> {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {
    return [];
  }
}

function toWorkspaceStack(detection: StackDetection): WorkspaceStack {
  return {
    status: detection.status,
    languages: detection.languages,
    frameworks: detection.frameworks,
    packageManager: detection.packageManager,
    testRunners: detection.testRunners,
    buildTools: detection.buildTools,
    missingDependencies: detection.missingDependencies,
    evidence: detection.evidence
  };
}

function summarizeGates(gates: readonly QualityGate[]): WorkspaceGateSummary {
  const summary = emptySummary();
  for (const gate of gates) {
    switch (gate.status) {
      case "passed":
        summary.passed += 1;
        break;
      case "failed":
        summary.failed += 1;
        break;
      case "pending":
        summary.pending += 1;
        break;
      case "skipped":
        summary.skipped += 1;
        break;
      case "setup-required":
        summary.setupRequired += 1;
        break;
    }
  }
  return summary;
}

function emptySummary(): WorkspaceGateSummary {
  return { passed: 0, failed: 0, pending: 0, skipped: 0, setupRequired: 0 };
}

function addSummaries(left: WorkspaceGateSummary, right: WorkspaceGateSummary): WorkspaceGateSummary {
  return {
    passed: left.passed + right.passed,
    failed: left.failed + right.failed,
    pending: left.pending + right.pending,
    skipped: left.skipped + right.skipped,
    setupRequired: left.setupRequired + right.setupRequired
  };
}

function isSamePath(left: string, right: string): boolean {
  return resolve(left) === resolve(right);
}

function isPathInside(parent: string, candidate: string): boolean {
  const rel = relative(resolve(parent), resolve(candidate));
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel));
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return false;
    }
    throw error;
  }
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
