import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  inspectPluginRegistration,
  planPluginRegistration,
  planPluginRemoval,
  planRegistrationText,
  planRemovalText,
  writePluginRegistration,
} from "../../src/installer/config-merge.js";

const tempRoots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-config-"));
  tempRoots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function parse(text: string): Record<string, unknown> {
  const withoutBlockComments = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const withoutLineComments = withoutBlockComments.replace(/^\s*\/\/.*$/gm, "");
  return JSON.parse(withoutLineComments) as Record<string, unknown>;
}

describe("configuration merge", () => {
  it("creates a plugins key in a project with no configuration", async () => {
    const root = await tempRoot();
    const plan = await planPluginRegistration(root);

    expect(plan.status).toBe("created");
    expect(plan.changed).toBe(true);
    await writePluginRegistration(plan);

    expect(JSON.parse(await readFile(join(root, "opencode.json"), "utf8"))).toEqual({
      plugins: [".opencode/plugins/hyperflow"],
    });
  });

  it("preserves comments, formatting and unrelated entries", () => {
    const before = [
      "{",
      "  // The theme is user-selected.",
      "  \"theme\": \"dark\",",
      "  \"plugins\": [\"./plugins/other\"],",
      "  /* keep this block */",
      "  \"model\": \"some-model\"",
      "}",
      "",
    ].join("\n");

    const planned = planRegistrationText(before);

    expect(planned.status).toBe("added");
    expect(planned.after).toContain("// The theme is user-selected.");
    expect(planned.after).toContain("/* keep this block */");
    expect(planned.after).toContain("\"model\": \"some-model\"");
    const parsed = parse(planned.after);
    expect(parsed.plugins).toEqual(["./plugins/other", ".opencode/plugins/hyperflow"]);
    expect(parsed.theme).toBe("dark");
  });

  it("carries a legacy registration over to the plugins key", () => {
    const planned = planRegistrationText(`${JSON.stringify({ plugin: ["opencode-hyperflow", "other-plugin"] }, null, 2)}\n`);

    expect(planned.status).toBe("migrated");
    const parsed = parse(planned.after);
    expect(parsed.plugins).toEqual([".opencode/plugins/hyperflow", "other-plugin"]);
    expect(parsed.plugin).toBeUndefined();
  });

  it("collapses a duplicate registration into one and removes the legacy key", () => {
    const before = `${JSON.stringify({
      plugin: ["opencode-hyperflow"],
      plugins: ["./plugins/other", ".opencode/plugins/hyperflow", "opencode-hyperflow"],
      unrelated: true,
    }, null, 2)}\n`;

    const planned = planRegistrationText(before);

    expect(planned.status).toBe("deduplicated");
    const parsed = parse(planned.after);
    expect(parsed.plugins).toEqual(["./plugins/other", ".opencode/plugins/hyperflow"]);
    expect(parsed.plugin).toBeUndefined();
    expect(parsed.unrelated).toBe(true);
  });

  it("reports an existing registration as present and writes nothing", async () => {
    const root = await tempRoot();
    await writeFile(join(root, "opencode.json"), `${JSON.stringify({ plugins: [".opencode/plugins/hyperflow"] }, null, 2)}\n`, "utf8");
    const before = await readFile(join(root, "opencode.json"), "utf8");

    const plan = await planPluginRegistration(root);

    expect(plan.status).toBe("present");
    expect(plan.changed).toBe(false);
    await writePluginRegistration(plan);
    await expect(readFile(join(root, "opencode.json"), "utf8")).resolves.toBe(before);
  });

  it("inspects both keys and reports duplicates", async () => {
    const root = await tempRoot();
    await writeFile(
      join(root, "opencode.json"),
      `${JSON.stringify({ plugin: ["opencode-hyperflow"], plugins: [".opencode/plugins/hyperflow"] }, null, 2)}\n`,
      "utf8",
    );

    const inspection = await inspectPluginRegistration(root);

    expect(inspection.hasLegacyKey).toBe(true);
    expect(inspection.hasPluginsKey).toBe(true);
    expect(inspection.registrations).toHaveLength(2);
    expect(inspection.duplicateCount).toBe(1);
  });

  it("removes only the HyperFlow registration and keeps the rest of the file", async () => {
    const before = [
      "{",
      "  // keep me",
      "  \"plugins\": [\"./plugins/other\", \".opencode/plugins/hyperflow\"],",
      "  \"model\": \"some-model\"",
      "}",
      "",
    ].join("\n");

    const planned = planRemovalText(before);

    expect(planned.removed).toBe(1);
    expect(planned.after).toContain("// keep me");
    expect(planned.after).toContain("\"model\": \"some-model\"");
    const parsed = parse(planned.after);
    expect(parsed.plugins).toEqual(["./plugins/other"]);

    const root = await tempRoot();
    await writeFile(join(root, "opencode.json"), before, "utf8");
    const removal = await planPluginRemoval(root);
    expect(removal.removed).toBe(1);
  });

  it("removes both keys when both register HyperFlow", () => {
    const before = `${JSON.stringify({
      plugin: ["opencode-hyperflow"],
      plugins: [".opencode/plugins/hyperflow"],
      keep: true,
    }, null, 2)}\n`;

    const planned = planRemovalText(before);

    expect(planned.removed).toBe(2);
    const parsed = JSON.parse(planned.after) as Record<string, unknown>;
    expect(parsed.plugin).toBeUndefined();
    expect(parsed.plugins).toBeUndefined();
    expect(parsed.keep).toBe(true);
  });

  it("leaves a configuration without HyperFlow untouched on removal", () => {
    const before = `${JSON.stringify({ plugins: ["./plugins/other"] }, null, 2)}\n`;
    const planned = planRemovalText(before);
    expect(planned.changed).toBe(false);
    expect(planned.after).toBe(before);
  });
});
