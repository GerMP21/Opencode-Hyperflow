import { exec } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

import { ArtifactRepository } from "../core/artifacts/index.js";
import { type State, type TestMap } from "../core/schemas/index.js";
import {
  PLUGIN_PACKAGE_NAME,
  inspectAgentModels,
  inspectPluginRegistration,
  isDirectoryPluginValue,
  stripJsonComments,
  type PluginConfigInspection,
} from "./config-merge.js";
import { managedHash } from "./conflict-policy.js";
import { readAgentModelRecord } from "./agent-models.js";
import { describePostureViolation, validateAgentPosture } from "./agent-posture.js";
import { composeModelReference } from "./presets.js";
import { HYPERFLOW_DIRS } from "./install.js";
import { hasBrowserStack, selectBrowserServer, type McpServerView } from "../core/browser-automation.js";
import { resolvePluginPackage, unresolvedPluginPackageMessage } from "./package-resolution.js";
import { readRecoveryRecord } from "./partial-recovery.js";
import { digestManagedContent, renderTemplateAssets, type TemplateAsset } from "./template-renderer.js";

export const DoctorOptionsSchema = z.object({
  target: z.string().min(1).default("."),
  json: z.boolean().default(false),
  executeCommands: z.boolean().default(true),
  commandTimeoutMs: z.number().int().positive().default(60_000),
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

/**
 * A measured count of files actually present. `null` means the directory does
 * not exist at all — distinct from a directory that exists and is empty (`0`).
 */
export interface DoctorAssetCounts {
  agents: number | null;
  commands: number | null;
  skills: number | null;
  tools: number | null;
  plugins: number | null;
}

export interface DoctorPluginInfo {
  id: string;
  version: string;
  hostContract: string;
  directory: string;
  registered: boolean;
  registrationKey: "plugins" | "plugin" | null;
}

export interface DoctorCommandResult {
  configured: boolean;
  command: string | null;
  status: "passed" | "failed" | "timeout" | "not-configured" | "not-executed";
  exitCode: number | null;
  output: string;
}

export type DoctorModelSource = "preset" | "override" | "inherit";

export interface DoctorAgentModel {
  agent: string;
  model: string | null;
  source: DoctorModelSource;
  edited: boolean;
}

export interface DoctorResult {
  ok: boolean;
  command: "doctor";
  target: string;
  repoRoot: string;
  openCodeConfig: string | null;
  assetCounts: DoctorAssetCounts;
  plugin: DoctorPluginInfo;
  stackStatus: "unknown" | "detected" | "selected" | null;
  git: { isRepo: boolean; path: string | null };
  configuredCommands: Record<string, string>;
  missingDependencies: string[];
  commandResults: { test: DoctorCommandResult; lint: DoctorCommandResult };
  partialInstall: boolean;
  corruptState: boolean;
  agentModels: DoctorAgentModel[];
  checks: DoctorCheck[];
}

export const PLUGIN_DIRECTORY_PATH = ".opencode/plugins/hyperflow";

export const PRD_DOCTOR_CHECKS = [
  "OpenCode installed",
  ".opencode exists",
  "commands available",
  "agents installed",
  "skills available",
  "tools available",
  "plugins registered",
  ".hyperflow exists",
  ".hyperflow/specs exists",
  ".hyperflow/questions exists",
  ".hyperflow/decisions exists",
  ".hyperflow/plans exists",
  "state.json valid",
  "test-map valid",
  "package manager detected or stack marked unknown",
  "git repository detected",
  "test command works if configured",
  "lint command works if configured",
] as const;

/** Every PRD check above is mapped to at least one emitted code. */
const PRD_CHECK_CODES: Readonly<Record<string, readonly string[]>> = {
  "OpenCode installed": ["OPENCODE_HOST_SUPPORTED"],
  ".opencode exists": ["OPENCODE_DIRECTORY_PRESENT", "OPENCODE_DIRECTORY_MISSING"],
  "commands available": ["COMMANDS_AVAILABLE", "COMMANDS_MISSING"],
  "agents installed": ["AGENTS_INSTALLED", "AGENTS_EMPTY", "AGENTS_DIRECTORY_MISSING"],
  "skills available": ["SKILLS_AVAILABLE", "SKILLS_MISSING"],
  "tools available": ["TOOLS_AVAILABLE", "TOOLS_MISSING"],
  "plugins registered": ["PLUGIN_REGISTERED", "PLUGIN_NOT_REGISTERED", "PLUGIN_REGISTRATION_DUPLICATE"],
  ".hyperflow exists": ["HYPERFLOW_DIRECTORY_PRESENT", "HYPERFLOW_DIRECTORY_MISSING"],
  ".hyperflow/specs exists": ["HYPERFLOW_DIRECTORY_PRESENT", "HYPERFLOW_DIRECTORY_MISSING"],
  ".hyperflow/questions exists": ["HYPERFLOW_DIRECTORY_PRESENT", "HYPERFLOW_DIRECTORY_MISSING"],
  ".hyperflow/decisions exists": ["HYPERFLOW_DIRECTORY_PRESENT", "HYPERFLOW_DIRECTORY_MISSING"],
  ".hyperflow/plans exists": ["HYPERFLOW_DIRECTORY_PRESENT", "HYPERFLOW_DIRECTORY_MISSING"],
  "state.json valid": ["STATE_SCHEMA_VALID", "STATE_MISSING", "STATE_SCHEMA_INVALID"],
  "test-map valid": ["CONFIGURED_COMMANDS_DETECTED", "TEST_MAP_MISSING", "TEST_MAP_INVALID"],
  "package manager detected or stack marked unknown": ["PACKAGE_MANAGER_READY", "STACK_MARKED_UNKNOWN"],
  "git repository detected": ["GIT_REPOSITORY", "GIT_REPOSITORY_MISSING"],
  "test command works if configured": ["TEST_COMMAND_PASSED", "TEST_COMMAND_FAILED", "TEST_COMMAND_SETUP_REQUIRED"],
  "lint command works if configured": ["LINT_COMMAND_PASSED", "LINT_COMMAND_FAILED", "LINT_COMMAND_SETUP_REQUIRED"],
};

const opencodeAssetDirectories = {
  agents: ".opencode/agents",
  commands: ".opencode/commands",
  skills: ".opencode/skills",
  tools: ".opencode/tools",
  plugins: ".opencode/plugins",
} as const;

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
  const inspection = await inspectPluginRegistration(repoRoot);
  const openCodeConfig = inspection.configPath;
  const assetCounts = await countInstalledAssets(repoRoot);
  const plugin = await readPluginInfo(repoRoot, inspection);
  const packageAssets = await loadExpectedAssets();
  const missingRequiredAssets: string[] = [];
  const missingOptionalAssets: string[] = [];
  const requiredAssets = packageAssets.filter((asset) => !asset.optional);
  const optionalAssets = packageAssets.filter((asset) => asset.optional);

  checks.push(repoRoot === target
    ? pass("REPO_ROOT_DETECTED", `Repository root is ${repoRoot}`, repoRoot, { name: basename(repoRoot) })
    : pass("REPO_ROOT_DETECTED", `Repository root detected at ${repoRoot}`, repoRoot, { target }));

  checks.push(isGitRepo ? pass("GIT_REPOSITORY", "Git repository detected", gitPath) : warn("GIT_REPOSITORY_MISSING", "No .git directory detected", repoRoot));

  const opencodeDirectory = join(repoRoot, ".opencode");
  checks.push(await isDirectory(opencodeDirectory)
    ? pass("OPENCODE_DIRECTORY_PRESENT", ".opencode directory exists", opencodeDirectory)
    : fail("OPENCODE_DIRECTORY_MISSING", ".opencode directory is missing", opencodeDirectory));

  checks.push(openCodeConfig === null
    ? warn("OPENCODE_CONFIG_MISSING", "OpenCode configuration was not found", repoRoot)
    : pass("OPENCODE_CONFIG_FOUND", `OpenCode configuration found at ${openCodeConfig}`, openCodeConfig));

  const host = await readHostContract(repoRoot);
  checks.push(!host.supported
    ? fail("OPENCODE_HOST_UNSUPPORTED", `OpenCode host contract ${host.contract} is below the supported 2.x minimum`, repoRoot, { source: host.source })
    : host.minorMatch
      ? pass("OPENCODE_HOST_SUPPORTED", `OpenCode 2 host contract ${host.contract} matches the audited minor ${AUDITED_HOST_MINOR}`, repoRoot, { source: host.source, audited: AUDITED_HOST_MINOR, projectDeclaration: host.projectDeclaration })
      : warn(
          "OPENCODE_HOST_MINOR_MISMATCH",
          `Declared host range ${host.contract} is outside the audited minor ${AUDITED_HOST_MINOR}; the plugin surface is only verified for ${AUDITED_HOST_MINOR}.x`,
          repoRoot,
          { source: host.source, declared: host.contract, audited: AUDITED_HOST_MINOR, projectDeclaration: host.projectDeclaration }
        ));

  for (const directory of HYPERFLOW_DIRS) {
    const directoryPath = join(repoRoot, directory);
    checks.push(await isDirectory(directoryPath)
      ? pass("HYPERFLOW_DIRECTORY_PRESENT", `${directory} exists`, directoryPath)
      : fail("HYPERFLOW_DIRECTORY_MISSING", `${directory} is missing`, directoryPath));
  }

  for (const asset of requiredAssets) {
    if (!(await exists(join(repoRoot, asset.path)))) {
      missingRequiredAssets.push(asset.path);
    }
  }
  for (const asset of optionalAssets) {
    if (!(await exists(join(repoRoot, asset.path)))) {
      missingOptionalAssets.push(asset.path);
    }
  }

  checks.push(missingRequiredAssets.length === 0
    ? pass("REQUIRED_ASSETS_PRESENT", "Required HyperFlow assets are present", opencodeDirectory)
    : fail("REQUIRED_ASSETS_MISSING", "Required HyperFlow assets are missing", opencodeDirectory, { missing: missingRequiredAssets }));
  checks.push(missingOptionalAssets.length === 0
    ? pass("OPTIONAL_ASSETS_PRESENT", "Optional HyperFlow assets are present", opencodeDirectory)
    : warn("OPTIONAL_ASSETS_MISSING", "Optional HyperFlow assets are missing", opencodeDirectory, { missing: missingOptionalAssets }));

  if (assetCounts.agents === null) {
    checks.push(fail("AGENTS_DIRECTORY_MISSING", "No .opencode/agents directory exists", join(repoRoot, opencodeAssetDirectories.agents)));
  } else if (assetCounts.agents === 0) {
    checks.push(fail("AGENTS_EMPTY", "The agents directory exists but contains no agent files", join(repoRoot, opencodeAssetDirectories.agents), { measured: 0 }));
  } else {
    checks.push(pass("AGENTS_INSTALLED", `${String(assetCounts.agents)} agent(s) installed`, join(repoRoot, opencodeAssetDirectories.agents), { measured: assetCounts.agents }));
    checks.push(await agentPostureCheck(repoRoot));
  }

  const pluginRegistered = plugin.registered;
  checks.push(await browserAutomationCheck(repoRoot, openCodeConfig));
  checks.push(availabilityCheck("commands", "COMMANDS_AVAILABLE", "COMMANDS_MISSING", assetCounts.commands, pluginRegistered, repoRoot));
  checks.push(availabilityCheck("skills", "SKILLS_AVAILABLE", "SKILLS_MISSING", assetCounts.skills, pluginRegistered, repoRoot));
  checks.push(availabilityCheck("tools", "TOOLS_AVAILABLE", "TOOLS_MISSING", assetCounts.tools, pluginRegistered, repoRoot));

  const pluginDirectory = join(repoRoot, PLUGIN_DIRECTORY_PATH);
  const manifestPath = join(pluginDirectory, "package.json");
  const entryPath = join(pluginDirectory, "index.js");
  const hasPluginDirectory = await isDirectory(pluginDirectory);
  const hasManifest = await exists(manifestPath);
  const hasEntry = await exists(entryPath);
  if (hasPluginDirectory && hasManifest && hasEntry) {
    checks.push(pass("PLUGIN_DIRECTORY_PRESENT", `Plugin directory installed at ${PLUGIN_DIRECTORY_PATH}`, pluginDirectory, { manifest: manifestPath, entry: entryPath }));
    checks.push(pass("PLUGIN_ENTRY_PRESENT", `Plugin entry point installed at ${PLUGIN_DIRECTORY_PATH}/index.js`, entryPath));
    checks.push(pluginPackageCheck(pluginDirectory));
  } else {
    checks.push(fail("PLUGIN_DIRECTORY_MISSING", `Plugin directory is missing its package.json or index.js at ${PLUGIN_DIRECTORY_PATH}`, pluginDirectory));
    if (hasPluginDirectory && hasManifest && !hasEntry) {
      checks.push(fail("PLUGIN_ENTRY_MISSING", `The plugin directory has no entry point at ${PLUGIN_DIRECTORY_PATH}/index.js, so the host cannot load HyperFlow`, entryPath));
    }
  }

  checks.push(pass("PLUGIN_IDENTITY", `Plugin identity ${plugin.id} (version ${plugin.version}, host ${plugin.hostContract})`, repoRoot, {
    id: plugin.id,
    version: plugin.version,
    hostContract: plugin.hostContract,
  }));

  checks.push(...registrationChecks(inspection));
  if (inspection.registrations.length === 1 && !isDirectoryPluginValue(inspection.registrations[0]!.value)) {
    checks.push(warn("PLUGIN_REGISTRATION_PATH_FORM", "The HyperFlow registration does not use the installed directory path", openCodeConfig ?? repoRoot, { value: inspection.registrations[0]!.value }));
  }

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
  checks.push(packageManagerCheck(stateResult.state, stackStatus, join(repoRoot, ".hyperflow", "state.json")));

  const testMapResult = await readTestMap(repoRoot, repository);
  checks.push(testMapResult.check);
  for (const dependency of testMapResult.missingDependencies) {
    checks.push(warn("MISSING_DEPENDENCY", `Missing dependency configured in test map: ${dependency}`, join(repoRoot, ".hyperflow", "test-map.json")));
  }

  const testResult = await runConfiguredCommand({
    root: repoRoot,
    kind: "test",
    command: selectTestCommand(testMapResult.configuredCommands),
    execute: parsed.executeCommands,
    timeoutMs: parsed.commandTimeoutMs,
    path: join(repoRoot, ".hyperflow", "test-map.json"),
  });
  checks.push(testResult.check);

  const lintCommand = testMapResult.configuredCommands.lint ?? testMapResult.configuredCommands["commands.lint"] ?? null;
  const lintResult = await runConfiguredCommand({
    root: repoRoot,
    kind: "lint",
    command: lintCommand,
    execute: parsed.executeCommands,
    timeoutMs: parsed.commandTimeoutMs,
    path: join(repoRoot, ".hyperflow", "test-map.json"),
  });
  checks.push(lintResult.check);

  const recoveryResult = await readPartialInstall(repoRoot);
  checks.push(recoveryResult.check);
  const partialInstall = recoveryResult.partialInstall
    || missingRequiredAssets.length > 0
    || checks.some((check) => check.code === "HYPERFLOW_DIRECTORY_MISSING");
  checks.push(partialInstall
    ? fail("PARTIAL_INSTALL_DETECTED", "HyperFlow installation appears incomplete", repoRoot)
    : pass("NO_PARTIAL_INSTALL", "No partial install indicators detected", repoRoot));

  const corruptState = stateResult.corruptState;
  if (corruptState) {
    checks.push(fail("CORRUPT_STATE_DETECTED", "HyperFlow state is corrupt or schema-invalid", join(repoRoot, ".hyperflow", "state.json")));
  }

  const agentModels = await readAgentModelReport(repoRoot);
  checks.push(pass(
    "AGENT_MODELS_REPORTED",
    `${String(agentModels.length)} agent model assignment(s) resolved`,
    join(repoRoot, ".opencode", "agents"),
    { models: agentModels },
  ));
  for (const entry of agentModels.filter((model) => model.edited)) {
    checks.push(warn(
      "AGENT_MODEL_EDITED",
      `Agent ${entry.agent} was edited from the version HyperFlow installed`,
      join(repoRoot, ".opencode", "agents", `${entry.agent}.md`),
      entry,
    ));
  }

  checks.push(...coverageChecks(checks));

  return {
    ok: checks.every((check) => check.severity !== "fail"),
    command: "doctor",
    target,
    repoRoot,
    openCodeConfig,
    assetCounts,
    plugin,
    stackStatus,
    git: { isRepo: isGitRepo, path: isGitRepo ? gitPath : null },
    configuredCommands: testMapResult.configuredCommands,
    missingDependencies: testMapResult.missingDependencies,
    commandResults: { test: testResult.result, lint: lintResult.result },
    partialInstall,
    corruptState,
    agentModels,
    checks,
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

async function readAgentModelReport(root: string): Promise<DoctorAgentModel[]> {
  const directory = join(root, opencodeAssetDirectories.agents);
  const files = await globFiles(directory).catch(() => []);
  const config = (await inspectAgentModels(root)).models;
  const record = await readAgentModelRecord(root);
  const report: DoctorAgentModel[] = [];

  for (const file of files.filter((entry) => entry.endsWith(".md")).sort()) {
    const agent = basename(file, ".md");
    const content = await readFile(file, "utf8");
    const hash = managedHash(content);
    const edited = hash !== null && hash !== digestManagedContent(content);
    const model = config[agent] ?? null;
    const recordedEntry = record?.agents[agent];
    const recorded = recordedEntry === undefined ? null : composeModelReference(recordedEntry);
    const source: DoctorModelSource = model === null
      ? "inherit"
      : recorded !== null && model === recorded
        ? "preset"
        : "override";
    report.push({ agent, model, source, edited });
  }

  return report;
}

async function countInstalledAssets(root: string): Promise<DoctorAssetCounts> {
  const agents = await countFiles(join(root, opencodeAssetDirectories.agents), (file) => file.endsWith(".md"));
  const commands = await countFiles(join(root, opencodeAssetDirectories.commands), (file) => file.endsWith(".md"));
  const skills = await countFiles(join(root, opencodeAssetDirectories.skills), (file) => basename(file) === "SKILL.md");
  const tools = await countFiles(join(root, opencodeAssetDirectories.tools));
  const plugins = await countDirectories(join(root, opencodeAssetDirectories.plugins));
  return { agents, commands, skills, tools, plugins };
}

async function countFiles(directory: string, predicate: (file: string) => boolean = () => true): Promise<number | null> {
  if (!(await isDirectory(directory))) {
    return null;
  }
  const files = await globFiles(directory).catch((error: unknown) => {
    if (isFileNotFoundError(error) || isNotDirectoryError(error)) {
      return [];
    }
    throw error;
  });
  return files.filter(predicate).length;
}

async function countDirectories(directory: string): Promise<number | null> {
  if (!(await isDirectory(directory))) {
    return null;
  }
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory()).length;
}

async function globFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? globFiles(path) : [path];
  }));
  return nested.flat();
}

/**
 * Rejects an installed agent that widens the posture. The packaged assets are
 * checked at build time; this catches a user-edited file after installation.
 */
async function agentPostureCheck(repoRoot: string): Promise<DoctorCheck> {
  const directory = join(repoRoot, ".opencode", "agents");
  const files = (await readdir(directory).catch(() => [])).filter((entry) => entry.endsWith(".md"));
  const assets = await Promise.all(
    files.map(async (entry) => ({
      path: entry,
      content: await readFile(join(directory, entry), "utf8").catch(() => "")
    }))
  );
  const violations = validateAgentPosture(assets);
  if (violations.length === 0) {
    return pass("AGENT_POSTURE_VALID", `${String(files.length)} agent(s) declare ask or deny for edits and shell`, directory);
  }
  return fail("AGENT_POSTURE_INVALID", violations.map(describePostureViolation).join("; "), directory, { violations });
}

function pluginPackageCheck(pluginDirectory: string): DoctorCheck {
  const resolution = resolvePluginPackage(pluginDirectory);
  if (resolution.resolved) {
    return pass("PLUGIN_PACKAGE_RESOLVED", `The plugin entry resolves ${PLUGIN_PACKAGE_NAME}`, pluginDirectory, { resolved: resolution.resolvedPath });
  }
  // The host loads the entry from the project, so an unresolvable package is a
  // plugin that registers nothing. It is a failure, not a warning.
  return fail(
    "PLUGIN_PACKAGE_UNRESOLVED",
    unresolvedPluginPackageMessage(PLUGIN_DIRECTORY_PATH, resolution),
    pluginDirectory,
  );
}

function availabilityCheck(
  kind: "commands" | "skills" | "tools",
  passCode: string,
  failCode: string,
  count: number | null,
  pluginRegistered: boolean,
  root: string,
): DoctorCheck {
  const path = join(root, `.opencode/${kind}`);
  if (count !== null && count > 0) {
    return pass(passCode, `${String(count)} ${kind} file(s) present in the project`, path, { measured: count });
  }
  if (pluginRegistered) {
    return pass(passCode, `No project ${kind} files; provided by the registered plugin`, path, { measured: 0 });
  }
  return fail(failCode, `No ${kind} available: no project files and the plugin is not registered`, path, { measured: count });
}

function packageManagerCheck(state: State | null, stackStatus: string | null, path: string): DoctorCheck {
  if (state !== null && state.project.packageManager !== null) {
    return pass("PACKAGE_MANAGER_READY", `Package manager detected: ${state.project.packageManager}`, path);
  }
  if (stackStatus === "unknown") {
    return pass("STACK_MARKED_UNKNOWN", "Stack is explicitly marked unknown; no package manager is selected yet", path);
  }
  return fail("PACKAGE_MANAGER_UNDETECTED", "No package manager is detected and the stack is not marked unknown", path);
}

function registrationChecks(inspection: PluginConfigInspection): DoctorCheck[] {
  const path = inspection.configPath ?? "opencode.json";
  if (inspection.registrations.length === 0) {
    return [fail("PLUGIN_NOT_REGISTERED", `The OpenCode configuration does not register HyperFlow under "plugins" (expected "${PLUGIN_DIRECTORY_PATH}")`, path)];
  }

  const checks: DoctorCheck[] = [];
  if (inspection.registrations.length > 1) {
    checks.push(fail("PLUGIN_REGISTRATION_DUPLICATE", `HyperFlow is registered ${String(inspection.registrations.length)} times in the OpenCode configuration`, path, { registrations: inspection.registrations }));
  } else {
    const registration = inspection.registrations[0]!;
    checks.push(pass("PLUGIN_REGISTERED", `HyperFlow is registered once under "${registration.key}"`, path, { value: registration.value, key: registration.key }));
  }

  if (inspection.hasLegacyKey) {
    checks.push(warn("PLUGIN_REGISTRATION_LEGACY", 'The legacy singular "plugin" key is still present; the current key is "plugins"', path));
  }
  if (inspection.hasLegacyKey && inspection.hasPluginsKey) {
    checks.push(fail("PLUGIN_REGISTRATION_LEGACY_KEY_PRESENT", 'Both the legacy "plugin" key and the current "plugins" key are present', path));
  }
  return checks;
}

function coverageChecks(checks: readonly DoctorCheck[]): DoctorCheck[] {
  const codes = new Set(checks.map((check) => check.code));
  const missing = PRD_DOCTOR_CHECKS.filter((check) => (PRD_CHECK_CODES[check] ?? []).every((code) => !codes.has(code)));
  if (missing.length > 0) {
    return [fail("DOCTOR_CHECKS_NOT_IMPLEMENTED", `PRD doctor checks without an implementation: ${missing.join(", ")}`, "doctor", { missing })];
  }
  return [pass("DOCTOR_CHECKS_IMPLEMENTED", `${String(PRD_DOCTOR_CHECKS.length)} of ${String(PRD_DOCTOR_CHECKS.length)} PRD doctor checks are implemented`, "doctor", { implemented: PRD_DOCTOR_CHECKS })];
}

async function readPluginInfo(root: string, inspection: PluginConfigInspection): Promise<DoctorPluginInfo> {
  const packagePath = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "package.json");
  const ownPackage = await readJsonFile(packagePath);
  const version = typeof ownPackage?.version === "string" ? ownPackage.version : "unknown";
  const dependencies = asRecord(ownPackage?.dependencies);
  const hostContract = typeof dependencies["@opencode/plugin"] === "string" ? dependencies["@opencode/plugin"] : "unknown";
  const registration = inspection.registrations[0];
  return {
    id: "hyperflow",
    version,
    hostContract,
    directory: join(root, PLUGIN_DIRECTORY_PATH),
    registered: inspection.registrations.length > 0,
    registrationKey: registration?.key ?? null,
  };
}

/** The host minor the release was audited against. */
export const AUDITED_HOST_MINOR = "2.3" as const;

export interface HostContract {
  contract: string;
  supported: boolean;
  minorMatch: boolean;
  source: string;
  projectDeclaration: string | null;
}

/**
 * The packaged range is what the plugin actually runs with; a project-level
 * declaration is reported but does not decide the verdict. The project is used
 * only when the packaged range cannot be read.
 */
export function hostContractFrom(packaged: string | undefined, project: string | undefined): HostContract {
  const projectDeclaration = typeof project === "string" ? project : null;
  if (typeof packaged === "string") {
    return {
      contract: packaged,
      supported: majorVersion(packaged) >= 2,
      minorMatch: matchesAuditedMinor(packaged),
      source: "opencode-hyperflow package",
      projectDeclaration
    };
  }
  if (typeof project === "string") {
    return {
      contract: project,
      supported: majorVersion(project) >= 2,
      minorMatch: matchesAuditedMinor(project),
      source: "project package.json",
      projectDeclaration
    };
  }
  return { contract: "unknown", supported: false, minorMatch: false, source: "none", projectDeclaration };
}

async function readHostContract(root: string): Promise<HostContract> {
  const projectPackage = await readJsonFile(join(root, "package.json"));
  const projectDependencies = { ...asRecord(projectPackage?.dependencies), ...asRecord(projectPackage?.devDependencies) };
  const project = projectDependencies["@opencode/plugin"];

  const ownPackage = await readJsonFile(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "package.json"));
  const packaged = asRecord(ownPackage?.dependencies)["@opencode/plugin"];

  return hostContractFrom(
    typeof packaged === "string" ? packaged : undefined,
    typeof project === "string" ? project : undefined
  );
}

function majorVersion(range: string): number {
  const match = /(\d+)/.exec(range);
  return match?.[1] === undefined ? 0 : Number.parseInt(match[1], 10);
}

/** True only when the declared range pins the major.minor that was audited. */
function matchesAuditedMinor(range: string): boolean {
  const match = /(\d+)\.(\d+)/.exec(range);
  if (match?.[1] === undefined || match[2] === undefined) return false;
  return `${match[1]}.${match[2]}` === AUDITED_HOST_MINOR;
}

async function loadExpectedAssets(): Promise<TemplateAsset[]> {
  return renderTemplateAssets({ minimal: false });
}

function selectTestCommand(commands: Record<string, string>): string | null {
  for (const key of ["unit", "integration", "bdd", "property", "fuzz", "coverage", "commands.test", "test"] as const) {
    const command = commands[key];
    if (command !== undefined && command.trim() !== "") {
      return command;
    }
  }
  return null;
}

interface ConfiguredCommandOptions {
  root: string;
  kind: "test" | "lint";
  command: string | null;
  execute: boolean;
  timeoutMs: number;
  path: string;
}

async function runConfiguredCommand(options: ConfiguredCommandOptions): Promise<{ check: DoctorCheck; result: DoctorCommandResult }> {
  const codePrefix = options.kind === "test" ? "TEST_COMMAND" : "LINT_COMMAND";
  if (options.command === null) {
    return {
      check: warn(`${codePrefix}_SETUP_REQUIRED`, `No ${options.kind} command is configured in the test map`, options.path),
      result: { configured: false, command: null, status: "not-configured", exitCode: null, output: "" },
    };
  }

  if (!options.execute) {
    return {
      check: warn(`${codePrefix}_SETUP_REQUIRED`, `A ${options.kind} command is configured but was not executed (command execution disabled)`, options.path, { command: options.command }),
      result: { configured: true, command: options.command, status: "not-executed", exitCode: null, output: "" },
    };
  }

  const outcome = await runCommand(options.command, options.root, options.timeoutMs);
  const output = truncate(`${outcome.stdout}${outcome.stderr}`.trim(), 4_000);
  const result: DoctorCommandResult = {
    configured: true,
    command: options.command,
    status: outcome.status,
    exitCode: outcome.exitCode,
    output,
  };

  if (outcome.status === "passed") {
    return {
      check: pass(`${codePrefix}_PASSED`, `The configured ${options.kind} command passed: ${options.command}`, options.path, {
        command: options.command,
        exitCode: 0,
        note: "The doctor itself writes no files; the executed command may have.",
      }),
      result,
    };
  }

  const message = outcome.status === "timeout"
    ? `The configured ${options.kind} command timed out after ${String(options.timeoutMs)}ms: ${options.command}`
    : `The configured ${options.kind} command failed (exit ${String(outcome.exitCode)}): ${options.command}`;
  return {
    check: fail(`${codePrefix}_FAILED`, message, options.path, {
      command: options.command,
      exitCode: outcome.exitCode,
      output,
      note: "The doctor itself writes no files; the executed command may have.",
    }),
    result,
  };
}

interface CommandOutcome {
  status: "passed" | "failed" | "timeout";
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

function runCommand(command: string, cwd: string, timeoutMs: number): Promise<CommandOutcome> {
  return new Promise((resolvePromise) => {
    exec(command, { cwd, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      if (error === null) {
        resolvePromise({ status: "passed", exitCode: 0, stdout, stderr });
        return;
      }
      const killed = error.killed === true;
      resolvePromise({
        status: killed ? "timeout" : "failed",
        exitCode: typeof error.code === "number" ? error.code : null,
        stdout,
        stderr,
      });
    });
  });
}

function truncate(text: string, maximum: number): string {
  return text.length <= maximum ? text : `${text.slice(0, maximum)}\n... (truncated)`;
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
    return { configuredCommands, missingDependencies: testMap.missingDependencies, check: pass("CONFIGURED_COMMANDS_DETECTED", `${String(Object.keys(configuredCommands).length)} configured command(s) detected`, testMapPath, { commands: configuredCommands }) };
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
    if (isFileNotFoundError(error) || isNotDirectoryError(error)) {
      return false;
    }
    throw error;
  });
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true).catch((error: unknown) => {
    if (isFileNotFoundError(error) || isNotDirectoryError(error)) {
      return false;
    }
    throw error;
  });
}

async function readJsonFile(path: string): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
    return typeof parsed === "object" && parsed !== null ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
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

/**
 * Browser automation is optional. Doctor reports whether a browser stack has a
 * configured server; it never enables, writes, or installs one.
 */
async function browserAutomationCheck(root: string, configPath: string | null): Promise<DoctorCheck> {
  if (!(await hasBrowserStack(root).catch(() => false))) {
    return pass("BROWSER_STACK_ABSENT", "No browser stack is registered; browser automation is optional", root);
  }
  const status = selectBrowserServer(await readMcpServers(configPath), true);
  return status.available
    ? pass("BROWSER_SERVER_AVAILABLE", status.reason, configPath ?? root, { server: status.server })
    : warn("BROWSER_SERVER_ABSENT", status.reason, configPath ?? root, { server: status.server });
}

async function readMcpServers(configPath: string | null): Promise<readonly McpServerView[]> {
  if (configPath === null) return [];
  const raw = await readFile(configPath, "utf8").catch(() => "");
  if (raw.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    try {
      parsed = JSON.parse(stripJsonComments(raw));
    } catch {
      return [];
    }
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const mcp = (parsed as { mcp?: unknown }).mcp;
  if (typeof mcp !== "object" || mcp === null) return [];
  return Object.entries(mcp as Record<string, unknown>).map(([name, value]) => {
    const disabled = typeof value === "object" && value !== null && (value as { disabled?: unknown }).disabled === true;
    return { name, status: { status: disabled ? "disabled" : "connected" } };
  });
}
