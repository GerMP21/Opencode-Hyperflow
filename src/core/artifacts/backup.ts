import { copyFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

function timestampForPath(date = new Date()): string {
  return date.toISOString().replaceAll(":", "-");
}

export function backupPathFor(path: string, date = new Date()): string {
  return `${path}.${timestampForPath(date)}.bak`;
}

export function originalPathFromBackup(path: string): string {
  return path.replace(/\.\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z\.bak$/, "");
}

/** True when the path is a backup this package created. */
export function isManagedBackup(path: string): boolean {
  return originalPathFromBackup(path) !== path;
}

export async function createBackup(path: string, date = new Date()): Promise<string> {
  const backupPath = backupPathFor(path, date);
  await mkdir(dirname(backupPath), { recursive: true });
  await copyFile(path, backupPath);
  return backupPath;
}

export async function restoreBackup(backupPath: string): Promise<string> {
  const originalPath = originalPathFromBackup(backupPath);
  if (originalPath === backupPath) {
    throw new Error(`Not a HyperFlow backup path: ${backupPath}`);
  }

  await mkdir(dirname(originalPath), { recursive: true });
  await copyFile(backupPath, originalPath);
  return originalPath;
}
