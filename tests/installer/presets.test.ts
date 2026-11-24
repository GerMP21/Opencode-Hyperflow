import { basename } from "node:path";

import { describe, expect, it } from "vitest";

import { composeModelReference, listPresetNames, loadPreset } from "../../src/installer/presets.js";
import { renderTemplateAssets } from "../../src/installer/template-renderer.js";

async function agentNames(): Promise<string[]> {
  return (await renderTemplateAssets({ minimal: false }))
    .filter((asset) => asset.kind === "agent")
    .map((asset) => basename(asset.path, ".md"));
}

describe("presets", () => {
  it("ships the named presets", async () => {
    expect(await listPresetNames()).toEqual(["free", "none", "openai", "opencode-go"]);
  });

  it("covers every installed agent", async () => {
    const names = await agentNames();
    for (const name of ["opencode-go", "free", "openai"]) {
      const preset = await loadPreset(name, names);
      expect(Object.keys(preset.agents).sort(), name).toEqual([...names].sort());
    }
    const preset = await loadPreset("opencode-go", names);
    expect(composeModelReference(preset.agents["build-engineer"]!)).toMatch(/#/);
  });

  it("rejects an unknown preset with the catalog", async () => {
    await expect(loadPreset("nope", await agentNames())).rejects.toThrow(/Unknown preset.*free.*none.*opencode-go/s);
  });

  it("rejects a preset that does not cover the installed agents", async () => {
    const names = [...await agentNames(), "ghost"];
    await expect(loadPreset("opencode-go", names)).rejects.toThrow(/missing agents: ghost/);
  });

  it("rejects a preset that names an unknown agent", async () => {
    const names = (await agentNames()).filter((name) => name !== "build-engineer");
    await expect(loadPreset("opencode-go", names)).rejects.toThrow(/unknown agents: build-engineer/);
  });

  it("none declares no agents and composes model-only references", async () => {
    const preset = await loadPreset("none", await agentNames());

    expect(preset.agents).toEqual({});
    expect(composeModelReference({ model: "provider/model" })).toBe("provider/model");
  });
});
