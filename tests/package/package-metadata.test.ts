import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const root = process.cwd();

describe("package metadata", () => {
  it("names the real repository and records the manifest version in the changelog", async () => {
    const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as {
      version: string;
      repository?: { url?: string };
      homepage?: string;
      bugs?: { url?: string };
    };
    const base = "https://github.com/GerMP21/Opencode-Hyperflow";

    expect(manifest.repository?.url).toBe(base);
    expect(manifest.homepage).toContain(base);
    expect(manifest.bugs?.url).toContain(base);

    const changelog = await readFile(join(root, "CHANGELOG.md"), "utf8");
    const escaped = manifest.version.replaceAll(".", "\\.");
    expect(new RegExp(`^## \\[${escaped}\\] — \\d{4}-\\d{2}-\\d{2}`, "m").test(changelog)).toBe(true);
  });

  it("does not ship the duplicate source asset tree", async () => {
    const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as { files: string[] };

    expect(manifest.files).not.toContain("src/assets");
    expect(manifest.files).toContain("dist");
  });

  it("maps every advertised export to a runtime file and a type declaration", async () => {
    const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as {
      exports: Record<string, { import?: string; types?: string } | string>;
    };

    const rootExport = manifest.exports["."];
    expect(rootExport).toMatchObject({ import: "./dist/index.js", types: "./dist/index.d.ts" });
    expect(manifest.exports["./dist/*.js"]).toMatchObject({ import: "./dist/*.js", types: "./dist/*.d.ts" });
    expect(manifest.exports["./dist/*"]).toBeUndefined();

    // dist exists after a build; a clean checkout runs this before the build.
    if (existsSync(join(root, "dist", "index.js"))) {
      expect(existsSync(join(root, "dist", "index.d.ts"))).toBe(true);
    }
  });

  it("keeps the README role table consistent with the opencode-go preset", async () => {
    const readme = await readFile(join(root, "README.md"), "utf8");
    const start = readme.indexOf("<summary>opencode-go role mapping</summary>");
    const end = readme.indexOf("</details>", start);
    expect(start).toBeGreaterThan(-1);
    const section = readme.slice(start, end);
    const rows = [...section.matchAll(/^\|\s*`([a-z-]+)`\s*\|\s*`([^`]+)`\s*\|$/gm)].map((match) => [match[1], match[2]] as const);

    const preset = JSON.parse(await readFile(join(root, "src", "assets", "opencode", "presets", "opencode-go.json"), "utf8")) as {
      agents: Record<string, { model: string; variant: string }>;
    };

    expect(rows).toHaveLength(Object.keys(preset.agents).length);
    for (const [agent, shown] of rows) {
      const entry = preset.agents[agent];
      expect(entry, `${agent} is in the preset`).toBeDefined();
      expect(shown, agent).toBe(`${entry?.model}#${entry?.variant}`);
    }
  });

  it("ignores derived HyperFlow state", async () => {
    const ignore = await readFile(join(root, ".gitignore"), "utf8");
    for (const pattern of [".hyperflow/telemetry/", ".hyperflow/verification/", ".hyperflow/backups/", ".hyperflow/audit.log"]) {
      expect(ignore, pattern).toContain(pattern);
    }
  });
});
