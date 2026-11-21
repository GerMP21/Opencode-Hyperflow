import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

import { PLUGIN_DIRECTORY } from "./config-merge.js";
import { assertSafeRelativePath } from "./path-safety.js";

export const TEMPLATE_VERSION = 1;
export const MANAGED_MARKER = "hyperflow-managed";

export const AGENTS_DIRECTORY = ".opencode/agents";

export const RenderTemplateOptionsSchema = z.object({
  minimal: z.boolean().default(false),
}).strict();

export type RenderTemplateOptions = z.infer<typeof RenderTemplateOptionsSchema>;

export type TemplateAssetKind = "agent" | "command" | "skill" | "plugin-manifest" | "seed";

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
 * Only agent files are installed outside the plugin directory. Commands and
 * skills ride along inside the plugin directory because the host loads them
 * from packaged content; tools are registered programmatically and have no
 * file form at all.
 */
export async function renderTemplateAssets(options: RenderTemplateOptions = { minimal: false }): Promise<TemplateAsset[]> {
  const parsed = RenderTemplateOptionsSchema.parse(options);
  const sourceRoot = assetsRoot();
  const agents = await readFlatAssets(join(sourceRoot, "agents"), ".md");
  const commands = await readFlatAssets(join(sourceRoot, "commands"), ".md");
  const skills = await readFlatAssets(join(sourceRoot, "skills"), null);
  const manifest = await readFile(join(sourceRoot, "package.json"), "utf8");

  const assets: TemplateAsset[] = [];

  for (const agent of agents) {
    assets.push({
      path: `${AGENTS_DIRECTORY}/${agent.relativePath}`,
      content: withManagedMarker(agent.body, agent.relativePath),
      version: TEMPLATE_VERSION,
      optional: false,
      kind: "agent",
    });
  }

  for (const command of commands) {
    assets.push({
      path: `${PLUGIN_DIRECTORY}/commands/${command.relativePath}`,
      content: withManagedMarker(command.body, command.relativePath),
      version: TEMPLATE_VERSION,
      optional: false,
      kind: "command",
    });
  }

  for (const skill of skills) {
    assets.push({
      path: `${PLUGIN_DIRECTORY}/skills/${skill.relativePath}`,
      content: withManagedMarker(skill.body, skill.relativePath),
      version: TEMPLATE_VERSION,
      optional: true,
      kind: "skill",
    });
  }

  assets.push({
    path: `${PLUGIN_DIRECTORY}/package.json`,
    content: withManagedMarker(manifest, "package.json"),
    version: TEMPLATE_VERSION,
    optional: false,
    kind: "plugin-manifest",
  });

  return assets
    .filter((asset) => !parsed.minimal || !asset.optional)
    .map((asset) => ({ ...asset, path: normalizeRelativePath(asset.path) }));
}

/**
 * Inserts the managed marker while keeping YAML frontmatter at the top of the
 * file. Agents and commands are frontmatter-delimited, so a marker placed
 * before the opening `---` would break the host's frontmatter parser.
 */
export function withManagedMarker(body: string, path: string): string {
  const marker = `${MANAGED_MARKER} version=${String(TEMPLATE_VERSION)}`;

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
