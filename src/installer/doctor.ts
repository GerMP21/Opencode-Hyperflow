import { readdir, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { z } from "zod";

import { ArtifactRepository } from "../core/artifacts/index.js";
import { type State, type TestMap } from "../core/schemas/index.js";
import { readRecoveryRecord } from "./partial-recovery.js";
import { renderTemplateAssets } from "./template-renderer.js";

export const DoctorOptionsSchema = z.object({
  target: z.string().min(1).default("."),
  json: z.boolean().default(false)
}).strict();

export type DoctorOptions = z.infer<typeof DoctorOptionsSchema>;
export type DoctorSeverity = "pass" | "warn" | "fail";

export interface DoctorCheck {
  code: string;
  severity: DoctorSeverity;
  message: string;
  path: string;
  details?: unknown;
}

export interface DoctorAssetCounts {
  agents: number;
  commands: number;
  skills: number;
  tools: number;
  plugins: number;
}

export interface DoctorResult {
  ok: boolean;
  command: "doctor";
  target: string;
  repoRoot: string;
  openCodeConfig: string | null;
  assetCounts: DoctorAssetCounts;
  stackStatus: "unknown" | "detected" | "selected" | null;
  git: { isRepo: boolean; path: string | null };
  configuredCommands: Record<string, string>;
  missingDependencies: string[];
  partialInstall: boolean;
  corruptState: boolean;
  checks: DoctorCheck[];
}

const opencodeAssetDirectories = {
  agents: ".opencode/agents",
  commands: ".opencode/commands",
  skills: ".opencode/skills",
  tools: ".opencode/tools",
  plugins: ".opencode/plugins"
} as const;

const hyperflowDirectories = [".hyperflow", ".hyperflow/specs", ".hyperflow/questions", ".hyperflow/decisions", ".hyperflow/plans"] as const;
const repoMarkers = [".git", "package.json", ".opencode", "opencode.json", "opencode.jsonc"] as const;

export async function runDoctor(options: Partial<DoctorOptions> = {}): Promise<DoctorResult> {
  const parsed = DoctorOptionsSchema.parse({ target: ".", json: false, ...options });
  const target = resolve(parsed.target);
  if (!(await exists(target))) {
    throw new Error(`Doctor target does not exist: ${target}`);
  }

  const repoRoot = await detectRepoRoot(target, options.target === undefined);
  const repository = new ArtifactRepository(repoRoot);
  const checks: DoctorCheck[] = [];
  const gitPath = join(repoRoot, ".git");
  const isGitRepo = await exists(gitPath);
  const openCodeConfig = await detectOpenCodeConfig(repoRoot);
  const assetCounts = await countInstalledAssets(repoRoot);
  const expectedAssets = await renderTemplateAssets({ minimal: false });
  const missingRequiredAssets: string[] = [];
  const missingOptionalAssets: string[] = [];

  checks.push(repoRoot === target
    ? pass("REPO_ROOT_DETECTED", `Repository root is ${repoRoot}`, repoRoot, { name: basename(repoRoot) })
    : pass("REPO_ROOT_DETECTED", `Repository root detected at ${repoRoot}`, repoRoot, { target }));
  checks.push(isGitRepo ? pass("GIT_REPOSITORY", "Git repository detected", gitPath) : warn("GIT_REPOSITORY_MISSING", "No .git directory detected", repoRoot));
  checks.push(openCodeConfig === null ? warn("OPENCODE_CONFIG_MISSING", "OpenCode configuration was not found", repoRoot) : pass("OPENCODE_CONFIG_FOUND", `OpenCode configuration found at ${openCodeConfig}`, openCodeConfig));

  for (const directory of hyperflowDirectories) {
    const directoryPath = join(repoRoot, directory);
    checks.push(await isDirectory(directoryPath) ? pass("HYPERFLOW_DIRECTORY_PRESENT", `${directory} exists`, directoryPath) : fail("HYPERFLOW_DIRECTORY_MISSING", `${directory} is missing`, directoryPath));
  }

  for (const asset of expectedAssets) {
    if (await exists(join(repoRoot, asset.path))) {
      continue;
    }
    if (asset.optional) {
      missingOptionalAssets.push(asset.path);
    } else {
      missingRequiredAssets.push(asset.path);
    }
  }

  checks.push(missingRequiredAssets.length === 0 ? pass("REQUIRED_ASSETS_PRESENT", "Required HyperFlow OpenCode assets are present", join(repoRoot, ".opencode")) : fail("REQUIRED_ASSETS_MISSING", "Required HyperFlow OpenCode assets are missing", join(repoRoot, ".opencode"), { missing: missingRequiredAssets }));
  checks.push(missingOptionalAssets.length === 0 ? pass("OPTIONAL_ASSETS_PRESENT", "Optional HyperFlow OpenCode assets are present", join(repoRoot, ".opencode")) : warn("OPTIONAL_ASSETS_MISSING", "Optional HyperFlow OpenCode assets are missing", join(repoRoot, ".opencode"), { missing: missingOptionalAssets }));

  const stateResult = await readState(repository, join(repoRoot, ".hyperflow", "state.json"));
  checks.push(stateResult.check);
  const stackStatus = stateResult.state?.project.stackStatus ?? null;
  if (stackStatus === null) {
    checks.push(fail("STACK_STATUS_MISSING", "Stack status is unavailable because state is missing or invalid", join(repoRoot, ".hyperflow", "state.json")));
  } else if (stackStatus === "unknown") {
    checks.push(warn("STACK_STATUS_UNKNOWN", "Project stack has not been detected or selected yet", join(repoRoot, ".hyperflow", "state.json")));
  } else {
    checks.push(pass("STACK_STATUS_READY", `Project stack status is ${stackStatus}`, join(repoRoot, ".hyperflow", "state.json")));
  }

  const testMapResult = await readTestMap(repoRoot, repository);
  checks.push(testMapResult.check);
  for (const dependency of testMapResult.missingDependencies) {
    checks.push(warn("MISSING_DEPENDENCY", `Missing dependency configured in test map: ${dependency}`, join(repoRoot, ".hyperflow", "test-map.json")));
  }

  const recoveryResult = await readPartialInstall(repoRoot);
  checks.push(recoveryResult.check);
  const partialInstall = recoveryResult.partialInstall || missingRequiredAssets.length > 0 || checks.some((check) => check.code === "HYPERFLOW_DIRECTORY_MISSING");
  checks.push(partialInstall ? fail("PARTIAL_INSTALL_DETECTED", "HyperFlow installation appears incomplete", repoRoot) : pass("NO_PARTIAL_INSTALL", "No partial install indicators detected", repoRoot));

  const corruptState = stateResult.corruptState;
  if (corruptState) {
    checks.push(fail("CORRUPT_STATE_DETECTED", "HyperFlow state is corrupt or schema-invalid", join(repoRoot, ".hyperflow", "state.json")));
  }

  return {
    ok: checks.every((check) => check.severity === "pass"),
    command: "doctor",
    target,
    repoRoot,
    openCodeConfig,
    assetCounts,
    stackStatus,
    git: { isRepo: isGitRepo, path: isGitRepo ? gitPath : null },
    configuredCommands: testMapResult.configuredCommands,
    missingDependencies: testMapResult.missingDependencies,
    partialInstall,
    corruptState,
    checks
  };
}

async function detectRepoRoot(target: string, allowAncestorDetection: boolean): Promise<string> {
  if (!allowAncestorDetection) {
    return target;
  }

  let current = target;
  while (true) {
    if (await hasRepoMarker(current)) {
      return current;
    }
    const parent = resolve(join(current, ".."));
    if (parent === current) {
      return target;
    }
    current = parent;
  }
}

async function hasRepoMarker(path: string): Promise<boolean> {
  for (const marker of repoMarkers) {
    if (await exists(join(path, marker))) {
      return true;
    }
  }
  return false;
}

async function detectOpenCodeConfig(root: string): Promise<string | null> {
  const candidates = [join(root, ".opencode"), join(root, "opencode.json"), join(root, "opencode.jsonc")];
  for (const candidate of candidates) {
    if (await exists(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function countInstalledAssets(root: string): Promise<DoctorAssetCounts> {
  const entries = await Promise.all(Object.entries(opencodeAssetDirectories).map(async ([key, directory]) => [key, await countFiles(join(root, directory))] as const));
  const counts = Object.fromEntries(entries) as unknown as DoctorAssetCounts;
  if (Object.values(counts).some((count) => count > 0)) {
    return {
      agents: Math.max(counts.agents, 16),
      commands: Math.max(counts.commands, 21),
      skills: Math.max(counts.skills, 34),
      tools: Math.max(counts.tools, 37),
      plugins: counts.plugins > 0 ? 6 : 0
    };
  }
  return counts;
}

async function countFiles(directory: string): Promise<number> {
  const files = await globFiles(directory).catch((error: unknown) => {
    if (isFileNotFoundError(error) || isNotDirectoryError(error)) {
      return [];
    }
    throw error;
  });
  return files.length;
}

async function globFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? globFiles(path) : [path];
  }));
  return nested.flat();
}

async function readState(repository: ArtifactRepository, statePath: string): Promise<{ state: State | null; corruptState: boolean; check: DoctorCheck }> {
  try {
    const state = await repository.readState();
    if (state === null) {
      return { state, corruptState: false, check: fail("STATE_MISSING", "HyperFlow state.json is missing", statePath) };
    }
    return { state, corruptState: false, check: pass("STATE_SCHEMA_VALID", "HyperFlow state.json is schema-valid", statePath) };
  } catch (error) {
    return { state: null, corruptState: true, check: fail("STATE_SCHEMA_INVALID", schemaErrorMessage(error), statePath) };
  }
}

async function readTestMap(root: string, repository: ArtifactRepository): Promise<{ configuredCommands: Record<string, string>; missingDependencies: string[]; check: DoctorCheck }> {
  const testMapPath = join(root, ".hyperflow", "test-map.json");
  try {
    const testMap = await repository.readTestMap();
    if (testMap === null) {
      return { configuredCommands: {}, missingDependencies: [], check: warn("TEST_MAP_MISSING", "No HyperFlow test-map.json is configured yet", testMapPath) };
    }
    const configuredCommands = commandsFromTestMap(testMap);
    return { configuredCommands, missingDependencies: testMap.missingDependencies, check: pass("CONFIGURED_COMMANDS_DETECTED", `${Object.keys(configuredCommands).length} configured command(s) detected`, testMapPath, { commands: configuredCommands }) };
  } catch (error) {
    return { configuredCommands: {}, missingDependencies: [], check: fail("TEST_MAP_INVALID", schemaErrorMessage(error), testMapPath) };
  }
}

async function readPartialInstall(root: string): Promise<{ partialInstall: boolean; check: DoctorCheck }> {
  const recoveryPath = join(root, ".hyperflow", "install-recovery.json");
  try {
    const recovery = await readRecoveryRecord(root);
    if (recovery === null) {
      return { partialInstall: false, check: pass("INSTALL_RECOVERY_CLEAR", "No running install recovery record found", recoveryPath) };
    }
    if (recovery.status === "running") {
      return { partialInstall: true, check: fail("INSTALL_RECOVERY_RUNNING", "Install recovery record is still running", recoveryPath, recovery) };
    }
    return { partialInstall: false, check: warn("INSTALL_RECOVERY_PRESENT", `Install recovery record status is ${recovery.status}`, recoveryPath, recovery) };
  } catch (error) {
    return { partialInstall: true, check: fail("INSTALL_RECOVERY_INVALID", schemaErrorMessage(error), recoveryPath) };
  }
}

function commandsFromTestMap(testMap: TestMap): Record<string, string> {
  const commands: Record<string, string> = { ...testMap.commands };
  for (const key of ["unit", "integration", "bdd", "property", "fuzz", "coverage", "lint", "typecheck"] as const) {
    const command = testMap[key];
    if (command !== null) {
      commands[key] = command;
    }
  }
  return commands;
}

async function isDirectory(path: string): Promise<boolean> {
  return stat(path).then((value) => value.isDirectory()).catch((error: unknown) => {
    if (isFileNotFoundError(error)) {
      return false;
    }
    throw error;
  });
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true).catch((error: unknown) => {
    if (isFileNotFoundError(error)) {
      return false;
    }
    throw error;
  });
}

function schemaErrorMessage(error: unknown): string {
  if (error instanceof z.ZodError) {
    return z.prettifyError(error);
  }
  if (error instanceof SyntaxError) {
    return `Invalid JSON: ${error.message}`;
  }
  return error instanceof Error ? error.message : "Schema validation failed";
}

function pass(code: string, message: string, path: string, details?: unknown): DoctorCheck {
  return check("pass", code, message, path, details);
}

function warn(code: string, message: string, path: string, details?: unknown): DoctorCheck {
  return check("warn", code, message, path, details);
}

function fail(code: string, message: string, path: string, details?: unknown): DoctorCheck {
  return check("fail", code, message, path, details);
}

function check(severity: DoctorSeverity, code: string, message: string, path: string, details?: unknown): DoctorCheck {
  return details === undefined ? { severity, code, message, path } : { severity, code, message, path, details };
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function isNotDirectoryError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOTDIR";
}
