import { readdir, readFile, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { homedir } from "node:os";

import { createBackup } from "../core/artifacts/index.js";
import { isManagedBackup } from "../core/artifacts/backup.js";
import { managedVersion } from "./conflict-policy.js";
import { AGENT_MODELS_PATH, readAgentModelRecord } from "./agent-models.js";
import { inspectAgentModels, planAgentModels, planEmptyAgentsRemoval, planPluginRemoval, writeAgentModels, writePluginRemoval } from "./config-merge.js";
import { composeModelReference } from "./presets.js";
import { renderPluginEntryAsset, renderPluginManifestAsset, renderTemplateAssets } from "./template-renderer.js";

export interface UninstallOptions {
  target?: string;
  global?: boolean;
  keepBackups?: boolean;
}

export interface UninstallResult {
  ok: boolean;
  target: string;
  isGlobal: boolean;
  filesRemoved: number;
  backupsKept: number;
  /** HyperFlow registrations removed from the OpenCode configuration. */
  configRemoved: number;
  /** Agent model values removed from the OpenCode configuration. */
  agentModelsRemoved: number;
  removedPaths: string[];
  preservedPaths: string[];
  errors: string[];
}

export async function uninstall(options: UninstallOptions = {}): Promise<UninstallResult> {
  const isGlobal = options.global ?? false;
  const keepBackups = options.keepBackups ?? true;
  const target = normalizeTarget(options.target ?? (isGlobal ? getGlobalTarget() : getLocalTarget()));

  const result: UninstallResult = {
    ok: true,
    target,
    isGlobal,
    filesRemoved: 0,
    backupsKept: 0,
    configRemoved: 0,
    agentModelsRemoved: 0,
    removedPaths: [],
    preservedPaths: [],
    errors: [],
  };

  try {
    const assets = [
      ...(await renderTemplateAssets({ minimal: false })),
      await renderPluginManifestAsset(),
      await renderPluginEntryAsset(),
    ];

    // Plan and back up the configuration before removing anything: a failed
    // backup refuses the uninstall instead of editing the file unprotected.
    // Any of the three edits (registration, model entries, empty-object prune)
    // needs the backup, so decide them together first.
    const configPlan = await planPluginRemoval(target);
    const record = await readAgentModelRecord(target);
    const desiredModels: Record<string, string | null> = {};
    if (record !== null) {
      const current = (await inspectAgentModels(target)).models;
      for (const [agent, entry] of Object.entries(record.agents)) {
        if (current[agent] === composeModelReference(entry)) desiredModels[agent] = null;
      }
    }
    const agentModelsRemoved = Object.keys(desiredModels).length;
    const emptyPrunePlanned = configPlan.before === null ? false : planEmptyAgentsRemoval(configPlan.before).changed;
    if ((configPlan.changed || agentModelsRemoved > 0 || emptyPrunePlanned) && configPlan.configPath !== null && configPlan.before !== null) {
      await createBackup(configPlan.configPath);
    }

    for (const asset of assets) {
      const targetPath = join(target, asset.path);
      try {
        const action = await removeAsset(targetPath);
        if (action === "removed") {
          result.filesRemoved += 1;
          result.removedPaths.push(asset.path);
        } else if (action === "preserved") {
          result.preservedPaths.push(asset.path);
        }
      } catch (error) {
        result.errors.push(`Failed to remove ${asset.path}: ${messageOf(error)}`);
      }

      // A staged update from a preserved hand-edited file is installer output
      // too; leaving it behind would look like a half-finished uninstall.
      await rm(`${targetPath}.new`, { force: true }).catch(() => undefined);
    }

    if (!keepBackups) {
      result.filesRemoved += await removeBackupsFor(target, backupPaths(target, assets, configPlan.configPath));
    } else {
      result.backupsKept = await countBackupsFor(target, backupPaths(target, assets, configPlan.configPath));
    }

    await pruneEmptyDirectories(target);

    if (configPlan.changed) {
      await writePluginRemoval(configPlan);
      result.configRemoved = configPlan.removed;
    }

    const recordAfter = await readAgentModelRecord(target);
    if (recordAfter !== null) {
      if (agentModelsRemoved > 0) {
        // Plan against the configuration after the registration removal, so
        // the model edit does not restore the stale file.
        const modelPlan = await planAgentModels(target, desiredModels);
        if (modelPlan.changed) {
          await writeAgentModels(modelPlan);
          result.agentModelsRemoved = agentModelsRemoved;
        }
      }
      await rm(join(target, AGENT_MODELS_PATH), { force: true });
      result.removedPaths.push(AGENT_MODELS_PATH);
    }

    // Removing the model entries can leave `"agents": {}` behind. Remove the
    // empty object while preserving the rest of the file's formatting.
    if (configPlan.configPath !== null) {
      const text = await readFile(configPlan.configPath, "utf8").catch(() => null);
      if (text !== null) {
        const pruned = planEmptyAgentsRemoval(text);
        if (pruned.changed) {
          await writeFile(configPlan.configPath, pruned.after, "utf8");
        }
      }
    }

    result.ok = result.errors.length === 0;
    return result;
  } catch (error) {
    result.errors.push(`Uninstall failed: ${messageOf(error)}`);
    result.ok = false;
    return result;
  }
}

async function removeAsset(targetPath: string): Promise<"removed" | "not-found" | "preserved"> {
  if (!(await fileExists(targetPath))) {
    return "not-found";
  }

  const content = await stat(targetPath);
  if (!content.isFile()) {
    return "not-found";
  }

  // Only files the installer wrote carry the managed marker. A user-modified
  // file loses the marker and is preserved rather than deleted.
  if (managedVersion(await readFile(targetPath, "utf8")) === null) {
    return "preserved";
  }

  await rm(targetPath);
  return "removed";
}

async function removeBackupsFor(target: string, paths: readonly string[]): Promise<number> {
  let removed = 0;
  for (const path of paths) {
    for (const candidate of await managedBackupsFor(target, path)) {
      await rm(candidate, { force: true });
      removed += 1;
    }
  }
  return removed;
}

async function countBackupsFor(target: string, paths: readonly string[]): Promise<number> {
  let kept = 0;
  for (const path of paths) {
    kept += (await managedBackupsFor(target, path)).length;
  }
  return kept;
}

/** Managed backups of one installed path, in its own directory. */
async function managedBackupsFor(target: string, path: string): Promise<string[]> {
  const directory = join(target, dirname(path));
  const prefix = `${basename(path)}.`;
  const entries = await readdir(directory).catch(() => []);
  return entries
    .filter((entry) => entry.startsWith(prefix))
    .map((entry) => join(directory, entry))
    .filter((candidate) => isManagedBackup(candidate));
}

/** Every path whose backups the installer may have created. */
function backupPaths(target: string, assets: ReadonlyArray<{ path: string }>, configPath: string | null): string[] {
  return [
    ...assets.map((asset) => asset.path),
    ...(configPath === null ? [] : [relative(target, configPath)])
  ];
}

async function pruneEmptyDirectories(target: string): Promise<void> {
  const candidates = [
    ".opencode/plugins/hyperflow",
    ".opencode/plugins",
    ".opencode/agents",
    ".opencode",
  ];

  for (const directory of candidates) {
    await removeIfEmptyTree(join(target, directory));
  }
}

async function removeIfEmptyTree(directory: string): Promise<boolean> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => null);
  if (entries === null) {
    return false;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !(await removeIfEmptyTree(join(directory, entry.name)))) {
      return false;
    }
  }
  await rmdir(directory).catch(() => undefined);
  return true;
}

function normalizeTarget(target: string): string {
  const resolved = resolve(target);
  return basename(resolved) === ".opencode" ? dirname(resolved) : resolved;
}

function getLocalTarget(): string {
  return process.cwd();
}

function getGlobalTarget(): string {
  return join(homedir(), ".config", "opencode");
}

async function fileExists(path: string): Promise<boolean> {
  return stat(path).then(() => true).catch(() => false);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
