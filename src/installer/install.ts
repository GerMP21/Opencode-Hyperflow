import { lstat, mkdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { homedir } from "node:os";

import { ArtifactRepository, createBackup } from "../core/artifacts/index.js";
import { createInitialState } from "../core/schemas/index.js";
import { AGENT_MODELS_PATH, planAgentModelMerge, writeAgentModelRecord } from "./agent-models.js";
import { decideFileConflict, type ConflictDecision } from "./conflict-policy.js";
import { PLUGIN_DIRECTORY, planPluginRegistration, writePluginRegistration, writeAgentModels } from "./config-merge.js";
import { resolvePluginPackage, unresolvedPluginPackageMessage } from "./package-resolution.js";
import { DEFAULT_PRESET, loadPreset } from "./presets.js";
import { renderPluginEntryAsset, renderPluginManifestAsset, renderTemplateAssets, TEMPLATE_VERSION, withManagedMarker, type TemplateAsset } from "./template-renderer.js";
import { describePostureViolation, validateAgentPosture } from "./agent-posture.js";
import { PartialInstallRecovery, rollbackPartialInstall } from "./partial-recovery.js";

export interface InstallHyperflowOptions {
  target: string;
  force?: boolean;
  dryRun?: boolean;
  minimal?: boolean;
  preset?: string;
  /**
   * Continue when the plugin directory cannot resolve the implementation
   * package. The registration is written but `doctor` keeps failing until the
   * package is added; the default is a hard failure.
   */
  allowUnresolved?: boolean;
}

export interface InstallAction {
  type: "create" | "overwrite" | "skip" | "conflict" | "edited" | "mkdir" | "create-directory" | "backup" | "rollback" | "config";
  path: string;
  reason?: string;
  backupPath?: string;
  stagedPath?: string;
}

export interface InstallHyperflowResult {
  ok: boolean;
  target: string;
  preset: string;
  agentModels: Record<string, string>;
  actions: InstallAction[];
  conflicts: InstallAction[];
  errors: string[];
  /** Non-fatal notices, such as an unresolved package during a dry run. */
  warnings: string[];
  /** Whether the plugin directory can resolve the implementation package. */
  packageResolved?: boolean;
  /** The resolved `opencode-hyperflow/package.json` path, when it resolves. */
  packagePath?: string | null;
  /** True when a failed install could not be rolled back cleanly. */
  partial?: boolean;
  /** Paths written before a failure, when the state is partial. */
  writtenPaths?: string[];
}

export const HYPERFLOW_DIRS = [
  ".hyperflow",
  ".hyperflow/prd",
  ".hyperflow/specs",
  ".hyperflow/questions",
  ".hyperflow/decisions",
  ".hyperflow/plans",
  ".hyperflow/architecture",
  ".hyperflow/contracts",
  ".hyperflow/ci",
  ".hyperflow/verification",
  ".hyperflow/telemetry",
  ".hyperflow/scheduler",
  ".hyperflow/ablation",
] as const;

export const OPENCODE_DIRS = [
  ".opencode",
  ".opencode/agents",
  ".opencode/plugins",
  ".opencode/plugins/hyperflow",
] as const;

/**
 * Seed artifacts the PRD requires a fresh install to leave behind. The
 * remaining `.hyperflow/` files are produced by commands as the workflow runs.
 */
const SEED_ASSETS = [
  {
    path: ".hyperflow/quality-gates.json",
    body: `${JSON.stringify({
      version: TEMPLATE_VERSION,
      gates: [
        { id: "typecheck", name: "Type check", status: "pending", command: null, required: false, lastRunAt: null, details: null },
        { id: "lint", name: "Lint", status: "pending", command: null, required: false, lastRunAt: null, details: null },
        { id: "unit", name: "Unit tests", status: "pending", command: null, required: true, lastRunAt: null, details: null },
      ],
    }, null, 2)}\n`,
  },
  {
    path: ".hyperflow/handoff.md",
    body: "# HyperFlow Handoff\n\nPhase: INITIALIZED\n\n## Next action\n\nContinue with hf-load-prd or hf-spec.\n",
  },
  {
    path: ".hyperflow/release.md",
    body: "# Release\n\nNo release has been prepared yet. The ship command writes this artifact.\n",
  },
  {
    path: ".hyperflow/rollback.md",
    body: "# Rollback\n\nNo rollback plan has been prepared yet. The ship command writes this artifact.\n",
  },
  {
    path: ".hyperflow/verification/coverage.json",
    body: `${JSON.stringify({ version: TEMPLATE_VERSION, available: false, percent: null, source: null }, null, 2)}\n`,
  },
  {
    path: ".hyperflow/verification/security-review.md",
    body: "# Security review\n\nNo security review has been run yet.\n",
  },
  {
    path: ".hyperflow/verification/fuzz.log",
    body: "",
  },
  {
    path: ".hyperflow/telemetry/summary.json",
    body: `${JSON.stringify({ version: TEMPLATE_VERSION, events: 0, metrics: {}, unavailable: [] }, null, 2)}\n`,
  },
] as const;

export async function installHyperflow(options: InstallHyperflowOptions): Promise<InstallHyperflowResult> {
  const target = resolve(options.target);
  const force = options.force ?? false;
  const dryRun = options.dryRun ?? false;
  const minimal = options.minimal ?? false;
  const presetName = options.preset ?? DEFAULT_PRESET;
  const allowUnresolved = options.allowUnresolved ?? false;

  const result: InstallHyperflowResult = {
    ok: true,
    target,
    preset: presetName,
    agentModels: {},
    actions: [],
    conflicts: [],
    errors: [],
    warnings: [],
  };
  let recovery: PartialInstallRecovery | null = null;

  try {
    const rendered = await renderTemplateAssets({ minimal });
    const postureViolations = validateAgentPosture(rendered.map((asset) => ({ path: asset.path, content: asset.content })));
    if (postureViolations.length > 0) {
      result.ok = false;
      result.errors.push(...postureViolations.map(describePostureViolation));
      return result;
    }
    const agentNames = rendered.map((asset) => basename(asset.path, ".md"));
    const preset = await loadPreset(presetName, agentNames);

    await checkNoSymlinkedDirs(target);

    if (!dryRun) {
      const rolledBack = await rollbackPartialInstall(target).catch(() => []);
      for (const operation of rolledBack) {
        result.actions.push({ type: "rollback", path: operation.path, reason: operation.type });
      }
    }

    const manifest = await renderPluginManifestAsset();
    const entry = await renderPluginEntryAsset();
    const seeds: TemplateAsset[] = SEED_ASSETS.map((seed) => ({
      path: seed.path,
      content: withManagedMarker(seed.body, seed.path),
      version: TEMPLATE_VERSION,
      optional: false,
      kind: "seed" as const,
    }));
    const assets = [...rendered, manifest, entry, ...seeds];

    // Plan every asset before writing anything. A conflict returns here with
    // zero writes: no directory, no configuration, no model update.
    const decisions: Array<{ asset: TemplateAsset; absPath: string; action: InstallAction }> = [];
    for (const asset of assets) {
      const absPath = join(target, asset.path);
      if (asset.kind === "seed" && await fileExists(absPath)) {
        decisions.push({ asset, absPath, action: { type: "skip", path: asset.path, reason: "existing-artifact" } });
        continue;
      }
      const decision = await decideFileConflict({
        path: absPath,
        desiredContent: asset.content,
        desiredVersion: TEMPLATE_VERSION,
        force,
      });
      decisions.push({ asset, absPath, action: decisionToAction(decision, asset) });
    }
    const conflicts = decisions.map((decision) => decision.action).filter((action) => action.type === "conflict");
    if (conflicts.length > 0) {
      result.conflicts.push(...conflicts);
      result.ok = false;
      return result;
    }

    // The host loads the directory, not the package: an entry that cannot
    // resolve its implementation registers nothing. Check before any write so
    // a failed install leaves no registration behind.
    const packageResolution = resolvePluginPackage(join(target, PLUGIN_DIRECTORY));
    result.packageResolved = packageResolution.resolved;
    result.packagePath = packageResolution.resolvedPath;
    if (!packageResolution.resolved) {
      const message = unresolvedPluginPackageMessage(PLUGIN_DIRECTORY, packageResolution);
      if (dryRun) {
        result.warnings.push(`${message} A real install would fail until the package is added.`);
      } else if (allowUnresolved) {
        result.warnings.push(`${message} Continuing because --allow-unresolved was passed; doctor reports a failure until the package is added.`);
      } else {
        result.ok = false;
        result.errors.push(message);
        return result;
      }
    }

    const plannedDirectories = new Set<string>();
    const hyperflowDirectory = join(target, ".hyperflow");
    if (!(await fileExists(hyperflowDirectory))) {
      plannedDirectories.add(hyperflowDirectory);
      result.actions.push({ type: "create-directory", path: hyperflowDirectory, reason: "missing" });
      if (!dryRun) {
        await mkdir(hyperflowDirectory, { recursive: true });
      }
    }

    recovery = new PartialInstallRecovery(target);
    await recovery.begin(dryRun);
    if (!dryRun && plannedDirectories.has(hyperflowDirectory)) {
      await recovery.recordCreatedDirectory(hyperflowDirectory, dryRun);
    }

    for (const dir of [...OPENCODE_DIRS, ...HYPERFLOW_DIRS.filter((directory) => directory !== ".hyperflow")]) {
      const dirPath = join(target, dir);
      if (await fileExists(dirPath)) {
        continue;
      }
      plannedDirectories.add(dirPath);
      result.actions.push({ type: "create-directory", path: dirPath, reason: "missing" });
      if (!dryRun) {
        await mkdir(dirPath, { recursive: true });
        await recovery.recordCreatedDirectory(dirPath, dryRun);
      }
    }

    for (const { asset, absPath, action } of decisions) {
      const dir = dirname(absPath);

      if (!(await fileExists(dir)) && !plannedDirectories.has(dir)) {
        plannedDirectories.add(dir);
        result.actions.push({ type: "create-directory", path: dir, reason: "missing" });
        if (!dryRun) {
          await mkdir(dir, { recursive: true });
          await recovery.recordCreatedDirectory(dir, dryRun);
        }
      }

      result.actions.push(action);
      if (dryRun) {
        continue;
      }
      if (action.type === "edited") {
        const stagedPath = `${absPath}.new`;
        await writeFile(stagedPath, asset.content, "utf8");
        await recovery.recordCreatedFile(stagedPath, dryRun);
        continue;
      }
      if (action.type !== "create" && action.type !== "overwrite") {
        continue;
      }
      if (action.type === "overwrite") {
        const backupPath = await createBackup(absPath);
        await recovery.recordBackup(absPath, backupPath, dryRun);
        result.actions.push({ type: "backup", path: absPath, backupPath, ...(action.reason === undefined ? {} : { reason: action.reason }) });
      }
      await writeFile(absPath, asset.content, "utf8");
      await recovery.recordCreatedFile(absPath, dryRun);
    }

    const configPlan = await planPluginRegistration(target);
    const configWasAbsent = configPlan.before === null;
    if (configPlan.changed) {
      result.actions.push({
        type: "config",
        path: configPlan.configPath,
        reason: `plugin-registration-${configPlan.status}`,
      });
      if (!dryRun) {
        if (configPlan.before !== null) {
          const backupPath = await createBackup(configPlan.configPath);
          await recovery.recordBackup(configPlan.configPath, backupPath, dryRun);
          result.actions.push({ type: "backup", path: configPlan.configPath, backupPath, reason: "plugin-registration" });
        }
        await writePluginRegistration(configPlan);
        await recovery.recordCreatedFile(configPlan.configPath, dryRun);
      } else if (configPlan.before !== null) {
        result.actions.push({ type: "backup", path: configPlan.configPath, reason: "plugin-registration" });
      }
    } else {
      result.actions.push({ type: "skip", path: configPlan.configPath, reason: "plugin-already-registered" });
    }

    const modelMerge = await planAgentModelMerge({ root: target, preset, presetName, agentNames });
    result.agentModels = modelMerge.effective;
    if (modelMerge.configPlan.changed) {
      result.actions.push({ type: "config", path: modelMerge.configPlan.configPath, reason: "agent-models" });
      if (!dryRun) {
        if (modelMerge.configPlan.before !== null && !configWasAbsent) {
          const backupPath = await createBackup(modelMerge.configPlan.configPath);
          await recovery.recordBackup(modelMerge.configPlan.configPath, backupPath, dryRun);
          result.actions.push({ type: "backup", path: modelMerge.configPlan.configPath, backupPath, reason: "agent-models" });
        }
        await writeAgentModels(modelMerge.configPlan);
        await recovery.recordCreatedFile(modelMerge.configPlan.configPath, dryRun);
      } else if (modelMerge.configPlan.before !== null && !configWasAbsent) {
        result.actions.push({ type: "backup", path: modelMerge.configPlan.configPath, reason: "agent-models" });
      }
    } else {
      result.actions.push({ type: "skip", path: modelMerge.configPlan.configPath, reason: "agent-models-unchanged" });
    }

    if (modelMerge.recordChanged) {
      result.actions.push({ type: "config", path: AGENT_MODELS_PATH, reason: "agent-models-record" });
      if (!dryRun) {
        await writeAgentModelRecord(target, modelMerge.nextRecord);
        await recovery.recordCreatedFile(join(target, AGENT_MODELS_PATH), dryRun);
      }
    }

    if (!dryRun) {
      const repository = new ArtifactRepository(target);
      const existing = await repository.readState().catch(() => null);
      if (existing === null) {
        const projectName = basename(target) || "project";
        const state = createInitialState(projectName);
        await repository.writeState({ ...state, project: { ...state.project, name: projectName, root: target } });
      }
    }

    if (result.conflicts.length > 0) {
      result.ok = false;
    }

    await recovery.complete(dryRun);
    return result;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (/symlink/i.test(msg)) {
      throw error;
    }
    result.errors.push(msg);
    result.ok = false;
    if (recovery !== null && !dryRun) {
      try {
        const rolledBack = await recovery.rollback(false);
        for (const operation of rolledBack) {
          result.actions.push({ type: "rollback", path: operation.path, reason: operation.type });
        }
      } catch (rollbackError) {
        result.partial = true;
        result.writtenPaths = recovery.recorded
          .filter((operation) => operation.type === "created-file" || operation.type === "created-directory")
          .map((operation) => operation.path);
        result.errors.push(`Rollback failed: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`);
      }
    }
    return result;
  }
}

/**
 * Creates the full `.hyperflow/` directory set without touching any files.
 * Shared by `install` and `init` so both produce the same tree.
 */
export async function ensureHyperflowTree(root: string): Promise<string[]> {
  const created: string[] = [];
  for (const dir of HYPERFLOW_DIRS) {
    const dirPath = join(root, dir);
    if (await fileExists(dirPath)) {
      continue;
    }
    await mkdir(dirPath, { recursive: true });
    created.push(dirPath);
  }
  return created;
}

async function checkNoSymlinkedDirs(target: string): Promise<void> {
  const managedDirs = [".opencode", ".hyperflow"];
  for (const dir of managedDirs) {
    const p = join(target, dir);
    const s = await lstat(p).catch(() => null);
    if (s?.isSymbolicLink()) {
      throw new Error("Refusing to install: " + dir + " is a symlink");
    }
  }
}

function decisionToAction(decision: ConflictDecision, asset: TemplateAsset): InstallAction {
  switch (decision.action) {
    case "create":
      return { type: "create", path: asset.path, reason: "missing" };
    case "overwrite":
      return { type: "overwrite", path: asset.path, reason: decision.reason };
    case "skip":
      return { type: "skip", path: asset.path, reason: decision.reason };
    case "edited":
      return { type: "edited", path: asset.path, reason: "edited-managed", stagedPath: `${asset.path}.new` };
    case "conflict":
      return { type: "conflict", path: asset.path, reason: decision.reason };
  }
}

async function fileExists(path: string): Promise<boolean> {
  return stat(path).then(() => true).catch(() => false);
}

export interface InstallOptions {
  target?: string;
  global?: boolean;
  dryRun?: boolean;
  force?: boolean;
  minimal?: boolean;
  preset?: string;
  allowUnresolved?: boolean;
}

export interface InstallResult {
  ok: boolean;
  target: string;
  isGlobal: boolean;
  filesInstalled: number;
  filesUpdated: number;
  filesBackedUp: number;
  errors: string[];
  warnings: string[];
  actions: InstallAction[];
}

export async function install(options: InstallOptions = {}): Promise<InstallResult> {
  const isGlobal = options.global ?? false;
  const target = options.target ?? (isGlobal ? getGlobalTarget() : getLocalTarget());

  const inner = await installHyperflow({
    target,
    force: options.force ?? false,
    dryRun: options.dryRun ?? false,
    minimal: options.minimal ?? false,
    allowUnresolved: options.allowUnresolved ?? false,
    ...(options.preset === undefined ? {} : { preset: options.preset }),
  });

  return {
    ok: inner.ok,
    target,
    isGlobal,
    filesInstalled: inner.actions.filter((action) => action.type === "create").length,
    filesUpdated: inner.actions.filter((action) => action.type === "overwrite").length,
    filesBackedUp: inner.actions.filter((action) => action.type === "backup").length,
    errors: [
      ...inner.errors,
      ...inner.conflicts.map((conflict) => "Conflict at " + conflict.path + ": " + (conflict.reason ?? "user file") + " (use --force to overwrite)"),
    ],
    warnings: inner.warnings,
    actions: inner.actions,
  };
}

function getLocalTarget(): string {
  return process.cwd();
}

function getGlobalTarget(): string {
  return join(homedir(), ".config", "opencode");
}
