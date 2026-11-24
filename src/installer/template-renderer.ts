import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

import { PLUGIN_DIRECTORY } from "./config-merge.js";
import { assertSafeRelativePath } from "./path-safety.js";

export const TEMPLATE_VERSION = 2;
export const MANAGED_MARKER = "hyperflow-managed";

/**
 * Digest of managed content with the marker line removed.
 *
 * The marker is inserted as its own line, so removing that line restores the
 * exact bytes HyperFlow wrote. This is what lets the installer tell an intact
 * managed file from one a user has edited.
 */
export function digestManagedContent(content: string): string {
  const withoutMarker = content.replace(/<!-- hyperflow-managed[^\n]*-->\n?/, "");
  return createHash("sha256").update(withoutMarker).digest("hex").slice(0, 16);
}

export const AGENTS_DIRECTORY = ".opencode/agents";

export const RenderTemplateOptionsSchema = z.object({
  minimal: z.boolean().default(false),
}).strict();

export type RenderTemplateOptions = z.infer<typeof RenderTemplateOptionsSchema>;

export type TemplateAssetKind = "agent" | "plugin-manifest" | "plugin-entry" | "seed";

export interface TemplateAsset {
  path: string;
  content: string;
  version: number;
  optional: boolean;
  kind: TemplateAssetKind;
}

/** The package the plugin directory points the host at. */
export const PLUGIN_PACKAGE_NAME = "opencode-hyperflow";

/**
 * Renders the assets the installer writes into a project.
 *
 * Only agents are installed as content: the host can list agents but cannot
 * add one, so they must exist as project files. Everything else ships inside
 * the `opencode-hyperflow` package — commands and their prompt bodies, skills,
 * and tools are registered by the plugin from packaged content. The plugin
 * directory is a two-file shim: a manifest that depends on the package, and an
 * entry module that re-exports the package's plugin definition.
 */
export async function renderTemplateAssets(options: RenderTemplateOptions = { minimal: false }): Promise<TemplateAsset[]> {
  RenderTemplateOptionsSchema.parse(options);
  const agents = await readFlatAssets(join(assetsRoot(), "agents"), ".md");
  const packageVersion = await ownPackageVersion();

  const assets: TemplateAsset[] = agents.map((agent) => ({
    path: `${AGENTS_DIRECTORY}/${agent.relativePath}`,
    content: withManagedMarker(agent.body, agent.relativePath),
    version: TEMPLATE_VERSION,
    optional: false,
    kind: "agent" as const,
  }));

  assets.push({
    path: `${PLUGIN_DIRECTORY}/package.json`,
    content: withManagedMarker(pluginManifest(packageVersion), "package.json"),
    version: TEMPLATE_VERSION,
    optional: false,
    kind: "plugin-manifest",
  });
  assets.push({
    path: `${PLUGIN_DIRECTORY}/index.js`,
    content: pluginEntry(),
    version: TEMPLATE_VERSION,
    optional: false,
    kind: "plugin-entry",
  });

  return assets.map((asset) => ({ ...asset, path: normalizeRelativePath(asset.path) }));
}

export function pluginManifest(packageVersion: string): string {
  const range = /^\d+\.\d+\.\d+/.test(packageVersion) ? `^${packageVersion}` : "*";
  return `${JSON.stringify({
    private: true,
    name: "hyperflow-opencode-plugin",
    version: packageVersion,
    type: "module",
    description: "Points OpenCode at the HyperFlow plugin shipped in the opencode-hyperflow package.",
    main: "./index.js",
    exports: { ".": "./index.js" },
    dependencies: { [PLUGIN_PACKAGE_NAME]: range },
  }, null, 2)}\n`;
}

export function pluginEntry(): string {
  return [
    `// ${MANAGED_MARKER} version=${String(TEMPLATE_VERSION)}`,
    `// The HyperFlow plugin, its commands, skills and tools live in the ${PLUGIN_PACKAGE_NAME} package.`,
    "// This file only points OpenCode at it; nothing else is copied into the project.",
    `export { default, HyperFlowPlugin } from "${PLUGIN_PACKAGE_NAME}";`,
    "",
  ].join("\n");
}

async function ownPackageVersion(): Promise<string> {
  try {
    const raw = await readFile(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "package.json"), "utf8");
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === "string" ? parsed.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

/**
 * Inserts the managed marker while keeping YAML frontmatter at the top of the
 * file. Agents and commands are frontmatter-delimited, so a marker placed
 * before the opening `---` would break the host's frontmatter parser.
 */
export function withManagedMarker(body: string, path: string): string {
  const digest = path.endsWith(".md") ? ` hash=${digestManagedContent(body)}` : "";
  const marker = `${MANAGED_MARKER} version=${String(TEMPLATE_VERSION)}${digest}`;

  if (path.endsWith(".json")) {
    try {
      const parsed = JSON.parse(body) as Record<string, unknown>;
      return `${JSON.stringify({ [MANAGED_MARKER]: { version: TEMPLATE_VERSION }, ...parsed }, null, 2)}\n`;
    } catch {
      return `// ${marker}\n${body}`;
    }
  }

  if (body.startsWith("---\n")) {
    const frontmatterEnd = body.indexOf("\n---\n", 4);
    if (frontmatterEnd !== -1) {
      const head = body.slice(0, frontmatterEnd + 5);
      return `${head}<!-- ${marker} -->\n${body.slice(frontmatterEnd + 5)}`;
    }
  }

  return `<!-- ${marker} -->\n${body}`;
}

function assetsRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "assets", "opencode");
}

interface SourceAsset {
  relativePath: string;
  body: string;
}

async function readFlatAssets(directory: string, extension: string | null): Promise<SourceAsset[]> {
  const files = await listFiles(directory);
  return Promise.all(
    files
      .filter((path) => !path.endsWith(".gitkeep"))
      .filter((path) => extension === null || path.endsWith(extension))
      .map(async (path) => ({
        relativePath: normalizeRelativePath(relative(directory, path)),
        body: await readFile(path, "utf8"),
      })),
  );
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? listFiles(path) : [path];
    }),
  );

  return nested.flat();
}

function normalizeRelativePath(path: string): string {
  return assertSafeRelativePath(path.replaceAll("\\", "/"));
}
