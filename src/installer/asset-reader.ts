import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface AssetFile {
  relativePath: string;
  content: string;
  category: "agents" | "commands" | "skills" | "tools" | "plugins" | "package";
}

/**
 * Read all OpenCode assets from src/assets/opencode/
 */
export async function readAssets(): Promise<AssetFile[]> {
  const assetsDir = join(__dirname, "..", "assets", "opencode");
  const files = await listFilesRecursive(assetsDir);
  
  const assets: AssetFile[] = [];
  
  for (const filePath of files) {
    const relativePath = relative(assetsDir, filePath);
    const content = await readFile(filePath, "utf8");
    const category = getAssetCategory(relativePath);
    
    assets.push({
      relativePath,
      content,
      category
    });
  }
  
  return assets;
}

/**
 * Get asset category based on path
 */
function getAssetCategory(relativePath: string): AssetFile["category"] {
  if (relativePath.startsWith("agents/")) return "agents";
  if (relativePath.startsWith("commands/")) return "commands";
  if (relativePath.startsWith("skills/")) return "skills";
  if (relativePath.startsWith("tools/")) return "tools";
  if (relativePath.startsWith("plugins/")) return "plugins";
  return "package";
}

/**
 * Recursively list all files in a directory
 */
async function listFilesRecursive(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = await listFilesRecursive(fullPath);
      files.push(...nested);
    } else {
      files.push(fullPath);
    }
  }
  
  return files;
}

/**
 * Check if a file is a backup file
 */
export function isBackupFile(filename: string): boolean {
  return /\.backup\.\d{8}-\d{6}$/.test(filename);
}

/**
 * Generate backup filename
 */
export function generateBackupFilename(original: string): string {
  const timestamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 15);
  return `${original}.backup.${timestamp}`;
}
