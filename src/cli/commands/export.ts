import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";

export interface ExportCliOptions {
  target: string;
  /** Destination for the bundle. Defaults to a sibling file outside the project. */
  output?: string;
}

export interface ExportCliResult {
  ok: boolean;
  command: "export";
  target: string;
  outputPath: string | null;
  artifacts: string[];
  missing: string[];
  error: string | null;
}

const REQUIRED_ARTIFACTS = [".hyperflow/state.json"] as const;
const SKIPPED_PATTERNS = [/\.bak$/, /\.backup\./, /\.lock$/, /install-recovery\.json$/];
const TEXT_EXTENSIONS = new Set([".md", ".json", ".yaml", ".yml", ".log", ".mmd", ".txt", ".toml", ".gql", ".graphql", ".proto", ".csv"]);

/**
 * `export` writes a single portable JSON bundle. Its shape is:
 *
 *   {
 *     "format": "hyperflow-export",
 *     "version": 1,
 *     "generatedAt": "<ISO timestamp>",
 *     "source": { "root": "<project>", "name": "<project name>" },
 *     "state": { ...parsed .hyperflow/state.json... },
 *     "artifacts": [{ "path": ".hyperflow/specs/SPEC-0001.md", "content": "..." }],
 *     "missingSections": ["plans"]
 *   }
 *
 * The project is only read. The default destination is a sibling of the
 * project directory, so exporting never modifies the project tree.
 */
export async function runExportCli(options: ExportCliOptions): Promise<ExportCliResult> {
  const root = resolve(options.target);
  const outputPath = options.output === undefined ? defaultOutputPath(root) : resolve(options.output);

  const missing: string[] = [];
  for (const relativePath of REQUIRED_ARTIFACTS) {
    if (!(await exists(join(root, relativePath)))) {
      missing.push(relativePath);
    }
  }
  if (missing.length > 0) {
    return {
      ok: false,
      command: "export",
      target: root,
      outputPath: null,
      artifacts: [],
      missing,
      error: `Required artifact missing: ${missing.join(", ")}. No bundle was written.`,
    };
  }

  const files = (await listHyperflowFiles(join(root, ".hyperflow"), root))
    .filter((file) => !SKIPPED_PATTERNS.some((pattern) => pattern.test(file)))
    .filter((file) => TEXT_EXTENSIONS.has(extname(file)))
    .sort();

  const artifacts = await Promise.all(files.map(async (file) => ({
    path: file,
    content: await readFile(join(root, file), "utf8"),
  })));

  const state = await readState(root);
  const missingSections = ["specs", "plans", "tasks", "verification"]
    .filter((section) => !files.some((file) =>
      file === `.hyperflow/${section}.json`
      || file === `.hyperflow/${section}.md`
      || file.startsWith(`.hyperflow/${section}/`)));

  const bundle = {
    format: "hyperflow-export",
    version: 1,
    generatedAt: new Date().toISOString(),
    source: { root, name: root.split("/").pop() ?? root },
    state,
    artifacts,
    missingSections,
  };

  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");

  return {
    ok: true,
    command: "export",
    target: root,
    outputPath,
    artifacts: artifacts.map((artifact) => artifact.path),
    missing: missingSections.map((section) => `.hyperflow/${section}`),
    error: null,
  };
}

function defaultOutputPath(root: string): string {
  const name = root.split("/").pop() ?? "project";
  return join(dirname(root), `${name}-hyperflow-export.json`);
}

async function readState(root: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(join(root, ".hyperflow", "state.json"), "utf8")) as unknown;
  } catch {
    return null;
  }
}

async function listHyperflowFiles(directory: string, baseRoot: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await listHyperflowFiles(path, baseRoot));
      continue;
    }
    if (entry.isFile()) {
      files.push(path.slice(baseRoot.length + 1).replaceAll("\\", "/"));
    }
  }
  return files;
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true).catch(() => false);
}
