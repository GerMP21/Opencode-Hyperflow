import { readdir, readFile } from "node:fs/promises";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

import { assertSafeRelativePath } from "./path-safety.js";

export const TEMPLATE_VERSION = 1;
export const MANAGED_MARKER = "hyperflow-managed";

export const RenderTemplateOptionsSchema = z.object({
  minimal: z.boolean().default(false)
}).strict();

export type RenderTemplateOptions = z.infer<typeof RenderTemplateOptionsSchema>;

export interface TemplateAsset {
  path: string;
  content: string;
  version: number;
  optional: boolean;
}

interface StubTemplateAsset {
  path: string;
  body: string;
  optional: boolean;
}

const stubTemplateAssets = [
  {
    path: ".opencode/agents/hyperflow.md",
    body: "# HyperFlow Agent Stub\n\nTask 8 replaces this stub with the production agent template.\n",
    optional: false
  },
  {
    path: ".opencode/commands/hyperflow.md",
    body: "# HyperFlow Command Stub\n\nTask 8 replaces this stub with the production command template.\n",
    optional: false
  },
  {
    path: ".opencode/skills/hyperflow.md",
    body: "# HyperFlow Skill Stub\n\nTask 8 replaces this optional stub with the production skill template.\n",
    optional: true
  },
  {
    path: ".opencode/tools/hyperflow.json",
    body: "{\n  \"name\": \"hyperflow-stub\",\n  \"description\": \"Task 8 replaces this optional stub.\"\n}\n",
    optional: true
  },
  {
    path: ".opencode/plugins/hyperflow.js",
    body: "// Task 8 replaces this optional HyperFlow plugin stub.\nexport default {};\n",
    optional: true
  }
] satisfies readonly StubTemplateAsset[];

export async function renderTemplateAssets(options: RenderTemplateOptions = { minimal: false }): Promise<TemplateAsset[]> {
  const parsed = RenderTemplateOptionsSchema.parse(options);
  const discovered = await readTemplateDirectoryAssets();
  const sourceAssets = discovered.length > 0 ? discovered : stubTemplateAssets;

  return sourceAssets
    .filter((asset) => !parsed.minimal || !asset.optional)
    .map((asset) => ({
      path: normalizeRelativePath(asset.path.startsWith(".opencode/") ? asset.path : `.opencode/${asset.path}`),
      content: withManagedMarker(asset.body, asset.path),
      version: TEMPLATE_VERSION,
      optional: asset.optional
    }));
}

function withManagedMarker(body: string, path: string): string {
  const ext = extname(path);

  if (ext === ".json") {
    try {
      const parsed = JSON.parse(body) as Record<string, unknown>;
      return `${JSON.stringify({ [MANAGED_MARKER]: { version: TEMPLATE_VERSION }, ...parsed }, null, 2)}\n`;
    } catch {
      return `// ${MANAGED_MARKER} version=${TEMPLATE_VERSION}\n${body}`;
    }
  }

  if (ext === ".ts" || ext === ".js" || ext === ".mjs" || ext === ".cjs") {
    return `// ${MANAGED_MARKER} version=${TEMPLATE_VERSION}\n${body}`;
  }

  return `<!-- ${MANAGED_MARKER} version=${TEMPLATE_VERSION} -->\n${body}`;
}

async function readTemplateDirectoryAssets(): Promise<StubTemplateAsset[]> {
  const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "assets", "opencode");
  const files = await listFiles(templatesDir).catch(() => []);
  const templateFiles = files.filter((path) => !path.endsWith(".gitkeep"));

  return Promise.all(
    templateFiles.map(async (path) => {
      const relativePath = normalizeRelativePath(relative(templatesDir, path));
      return {
        path: relativePath,
        body: await readFile(path, "utf8"),
        optional: isOptionalAsset(relativePath)
      };
    })
  );
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? listFiles(path) : [path];
    })
  );

  return nested.flat();
}

function isOptionalAsset(path: string): boolean {
  return path.startsWith("skills/") || path.startsWith("tools/") || path.startsWith("plugins/");
}

function normalizeRelativePath(path: string): string {
  return assertSafeRelativePath(path.replaceAll("\\", "/"));
}
