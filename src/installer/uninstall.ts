import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { readAssets, isBackupFile } from "./asset-reader.js";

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
  errors: string[];
}

export async function uninstall(options: UninstallOptions = {}): Promise<UninstallResult> {
  const isGlobal = options.global ?? false;
  const keepBackups = options.keepBackups ?? true;
  const target = options.target ?? (isGlobal ? getGlobalTarget() : getLocalTarget());
  
  const result: UninstallResult = {
    ok: true,
    target,
    isGlobal,
    filesRemoved: 0,
    backupsKept: 0,
    errors: []
  };
  
  try {
    const assets = await readAssets();
    
    for (const asset of assets) {
      try {
        const targetPath = join(target, asset.relativePath);
        const action = await removeAsset(targetPath, keepBackups);
        
        if (action === "removed") result.filesRemoved++;
        if (action === "backup-kept") result.backupsKept++;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        result.errors.push(`Failed to remove ${asset.relativePath}: ${message}`);
      }
    }
    
    // Try to remove empty directories
    await cleanupEmptyDirs(target);
    
    result.ok = result.errors.length === 0;
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    result.errors.push(`Uninstall failed: ${message}`);
    result.ok = false;
    return result;
  }
}

async function removeAsset(targetPath: string, keepBackups: boolean): Promise<"removed" | "backup-kept" | "not-found"> {
  const exists = await fileExists(targetPath);
  
  if (!exists) {
    return "not-found";
  }
  
  const filename = targetPath.split("/").pop() || "";
  
  if (isBackupFile(filename) && keepBackups) {
    return "backup-kept";
  }
  
  await rm(targetPath);
  return "removed";
}

async function cleanupEmptyDirs(target: string): Promise<void> {
  const dirs = ["agents", "commands", "skills", "tools", "plugins"];
  
  for (const dir of dirs) {
    const dirPath = join(target, dir);
    try {
      const entries = await readdir(dirPath);
      if (entries.length === 0) {
        await rm(dirPath, { recursive: true });
      }
    } catch {
      // Directory doesn't exist or can't be read, ignore
    }
  }
}

function getLocalTarget(): string {
  return join(process.cwd(), ".opencode");
}

function getGlobalTarget(): string {
  return join(homedir(), ".config", "opencode");
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}
