import { readdir, readFile, rm, rmdir, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { homedir } from "node:os";

import { managedVersion } from "./conflict-policy.js";
import { AGENT_MODELS_PATH, readAgentModelRecord } from "./agent-models.js";
import { inspectAgentModels, planAgentModels, planPluginRemoval, writeAgentModels, writePluginRemoval } from "./config-merge.js";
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

    for (const asset of assets) {
      const targetPath = join(target, asset.path);
      try {
        const action = await removeAsset(targetPath, keepBackups);
        if (action === "removed") {
          result.filesRemoved += 1;
          result.removedPaths.push(asset.path);
        } else if (action === "backup-kept") {
          result.backupsKept += 1;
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
      result.filesRemoved += await removeBackupsFor(target, assets.map((asset) => asset.path));
    }

    await pruneEmptyDirectories(target);

    const configPlan = await planPluginRemoval(target);
    if (configPlan.changed) {
      await writePluginRemoval(configPlan);
      result.configRemoved = configPlan.removed;
    }

    const record = await readAgentModelRecord(target);
    if (record !== null) {
      const current = (await inspectAgentModels(target)).models;
      const desired: Record<string, string | null> = {};
      for (const [agent, entry] of Object.entries(record.agents)) {
        if (current[agent] === composeModelReference(entry)) {
          desired[agent] = null;
        }
      }
      if (Object.keys(desired).length > 0) {
        const modelPlan = await planAgentModels(target, desired);
        if (modelPlan.changed) {
          await writeAgentModels(modelPlan);
          result.agentModelsRemoved = Object.keys(desired).length;
        }
      }
      await rm(join(target, AGENT_MODELS_PATH), { force: true });
      result.removedPaths.push(AGENT_MODELS_PATH);
    }

    result.ok = result.errors.length === 0;
    return result;
  } catch (error) {
    result.errors.push(`Uninstall failed: ${messageOf(error)}`);
    result.ok = false;
    return result;
  }
}

async function removeAsset(targetPath: string, keepBackups: boolean): Promise<"removed" | "backup-kept" | "not-found" | "preserved"> {
  if (!(await fileExists(targetPath))) {
    return "not-found";
  }

  const filename = basename(targetPath);
  if (isBackupFile(filename) && keepBackups) {
    return "backup-kept";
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
    const directory = join(target, dirname(path));
    const prefix = `${basename(path)}.backup.`;
    const entries = await readdir(directory).catch(() => []);
    for (const entry of entries) {
      if (entry.startsWith(prefix) && isBackupFile(entry)) {
        await rm(join(directory, entry), { force: true });
        removed += 1;
      }
    }
  }
  return removed;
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

export function isBackupFile(filename: string): boolean {
  return /\.backup\.\d{8}-\d{6}$/.test(filename);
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
