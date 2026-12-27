import { readdir, readFile, stat } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { relativePosix } from "../core/paths.js";
import { z } from "zod";

export const ProjectConventionsSchema = z.object({
  targetDir: z.string().min(1),
  folders: z.array(z.string().min(1)),
  sourceFolders: z.array(z.string().min(1)),
  testFolders: z.array(z.string().min(1)),
  testFilePatterns: z.array(z.string().min(1)),
  importStyles: z.array(z.enum(["esm", "commonjs", "python-import", "go-import", "rust-use"])),
  namingConventions: z.array(z.enum(["kebab-case", "camelCase", "PascalCase", "snake_case"])),
  packageLayout: z.string().min(1).nullable()
}).strict();

export type ProjectConventions = z.infer<typeof ProjectConventionsSchema>;

export async function detectProjectConventions(targetDir: string): Promise<ProjectConventions> {
  const root = resolve(targetDir);
  const files = await listFiles(root);
  const folders = await topLevelDirectories(root);
  const sourceFolders = folders.filter((folder) => ["src", "app", "pages", "lib", "cmd", "internal", "pkg"].includes(folder));
  const testFolders = folders.filter((folder) => ["test", "tests", "__tests__", "spec"].includes(folder));
  const importStyles = new Set<ProjectConventions["importStyles"][number]>();
  const namingConventions = new Set<ProjectConventions["namingConventions"][number]>();
  const testFilePatterns = new Set<string>();

  for (const file of files) {
    const name = basename(file);
    const relativePath = relativePosix(root, file);
    if (/[a-z0-9]+-[a-z0-9-]+/.test(name)) namingConventions.add("kebab-case");
    if (/[a-z]+[A-Z][A-Za-z]*/.test(name)) namingConventions.add("camelCase");
    if (/^[A-Z][A-Za-z0-9]+/.test(name)) namingConventions.add("PascalCase");
    if (/[a-z0-9]+_[a-z0-9_]+/.test(name)) namingConventions.add("snake_case");
    if (/\.test\.[cm]?[jt]sx?$/.test(name)) testFilePatterns.add("*.test.{ts,tsx,js,jsx}");
    if (/\.spec\.[cm]?[jt]sx?$/.test(name)) testFilePatterns.add("*.spec.{ts,tsx,js,jsx}");
    if (/^test_.*\.py$/.test(name)) testFilePatterns.add("test_*.py");
    if (/.*_test\.py$/.test(name)) testFilePatterns.add("*_test.py");
    if (/.*_test\.go$/.test(name)) testFilePatterns.add("*_test.go");
    if (relativePath.includes("tests/") && extname(name) === ".rs") testFilePatterns.add("tests/*.rs");

    if ([".ts", ".tsx", ".js", ".jsx", ".mjs"].includes(extname(name))) {
      const content = await readSmall(file);
      if (/^\s*import\s/m.test(content)) importStyles.add("esm");
      if (/require\(/.test(content)) importStyles.add("commonjs");
    }
    if (extname(name) === ".py") {
      const content = await readSmall(file);
      if (/^\s*(from\s+\S+\s+import|import\s+\S+)/m.test(content)) importStyles.add("python-import");
    }
    if (extname(name) === ".go") importStyles.add("go-import");
    if (extname(name) === ".rs") importStyles.add("rust-use");
  }

  return ProjectConventionsSchema.parse({
    targetDir: root,
    folders,
    sourceFolders,
    testFolders,
    testFilePatterns: [...testFilePatterns],
    importStyles: [...importStyles],
    namingConventions: [...namingConventions],
    packageLayout: inferPackageLayout(folders)
  });
}

export const hf_detect_project_conventions = detectProjectConventions;

function inferPackageLayout(folders: string[]): string | null {
  if (folders.includes("src")) return "src-layout";
  if (folders.includes("app")) return "app-layout";
  if (folders.includes("cmd") || folders.includes("internal")) return "go-standard-layout";
  return null;
}

async function topLevelDirectories(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).map((entry) => entry.name).sort();
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", ".git", "dist", ".hyperflow", ".opencode"].includes(entry.name)) return [];
      return listFiles(path);
    }
    return [path];
  }));
  return nested.flat();
}

async function readSmall(path: string): Promise<string> {
  const stats = await stat(path);
  if (stats.size > 64_000) return "";
  return readFile(path, "utf8");
}
