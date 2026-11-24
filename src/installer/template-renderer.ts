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

export type TemplateAssetKind = "agent" | "plugin-manifest" | "seed";

export interface TemplateAsset {
  path: string;
  content: string;
  version: number;
  optional: boolean;
  kind: TemplateAssetKind;
}

/**
 * Renders the assets the installer writes into a project.
 *
 * The installer's whole job is the agent surface: the host's agent API can
 * list, get, update and remove agents but cannot add one, so agents must be
 * installed files. Command prompt bodies and skills are packaged with the
 * plugin and registered from the package, and tools have no file form at all.
 */
export async function renderTemplateAssets(options: RenderTemplateOptions = { minimal: false }): Promise<TemplateAsset[]> {
  const parsed = RenderTemplateOptionsSchema.parse(options);
  const sourceRoot = assetsRoot();
  const agents = await readFlatAssets(join(sourceRoot, "agents"), ".md");

  return agents
    .map((agent) => ({
      path: normalizeRelativePath(`${AGENTS_DIRECTORY}/${agent.relativePath}`),
      content: withManagedMarker(agent.body, agent.relativePath),
      version: TEMPLATE_VERSION,
      optional: false,
      kind: "agent" as const,
    }))
    .filter((asset) => !parsed.minimal || !asset.optional);
}

/**
 * Renders the plugin manifest the installer writes to
 * `.opencode/plugins/hyperflow/package.json`.
 *
 * It is a distinct asset kind, not a command or a skill: the directory is what
 * makes the host load the plugin, and the manifest inside it is what tells the
 * host how to do so. Commands and skills stay out of the project entirely.
 */
export async function renderPluginManifestAsset(): Promise<TemplateAsset> {
  const manifest = await readFile(join(assetsRoot(), "package.json"), "utf8");
  return {
    path: normalizeRelativePath(`${PLUGIN_DIRECTORY}/package.json`),
    content: withManagedMarker(manifest, "package.json"),
    version: TEMPLATE_VERSION,
    optional: false,
    kind: "plugin-manifest",
  };
}

/**
 * Renders the plugin entry point the installer writes to
 * `.opencode/plugins/hyperflow/index.js`.
 *
 * The host loads a plugin from the directory named in `opencode.json`, and it
 * needs an entry file there: a directory with a manifest and no entry point is
 * a plugin the host cannot load, which it reports as "Plugin entrypoint not
 * found". The entry file re-exports the installed package's default export, so
 * the project holds no second copy of the implementation.
 */
export async function renderPluginEntryAsset(): Promise<TemplateAsset> {
  const entry = await readFile(join(assetsRoot(), "index.js"), "utf8");
  return {
    path: normalizeRelativePath(`${PLUGIN_DIRECTORY}/index.js`),
    content: withManagedMarker(entry, "index.js"),
    version: TEMPLATE_VERSION,
    optional: false,
    kind: "plugin-manifest",
  };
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

  // A JavaScript module cannot carry an HTML comment: `<!--` is a syntax error
  // in a module, and the plugin entry file is one.
  if (path.endsWith(".js") || path.endsWith(".mjs")) {
    return `// ${marker}\n${body}`;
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
