import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

/**
 * Model presets for the installed agent surface.
 *
 * A preset is data, not code: adding one is a JSON file under
 * `assets/opencode/presets/`. The preset records a model and an optional
 * variant separately; the installer composes the host's model reference.
 */

export const DEFAULT_PRESET = "opencode-go";
export const NO_PRESET = "none";

export const PresetEntrySchema = z.object({
  model: z.string().min(1),
  variant: z.string().min(1).optional(),
}).strict();

export const PresetSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  agents: z.record(z.string(), PresetEntrySchema),
}).strict();

export type PresetEntry = z.infer<typeof PresetEntrySchema>;
export type Preset = z.infer<typeof PresetSchema>;

export function composeModelReference(entry: PresetEntry): string {
  return entry.variant === undefined ? entry.model : `${entry.model}#${entry.variant}`;
}

export function presetsRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "assets", "opencode", "presets");
}

export async function listPresetNames(): Promise<string[]> {
  const entries = await readdir(presetsRoot(), { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name.slice(0, -".json".length))
    .sort();
}

export async function loadPreset(name: string, agentNames: readonly string[]): Promise<Preset> {
  const available = await listPresetNames();
  if (!available.includes(name)) {
    throw new Error(`Unknown preset "${name}". Available presets: ${available.join(", ")}`);
  }

  const raw: unknown = JSON.parse(await readFile(join(presetsRoot(), `${name}.json`), "utf8"));
  const preset = PresetSchema.parse(raw);
  if (preset.name !== name) {
    throw new Error(`Preset file "${name}.json" declares the name "${preset.name}"`);
  }

  if (name === NO_PRESET) {
    const declared = Object.keys(preset.agents);
    if (declared.length > 0) {
      throw new Error(`The "${NO_PRESET}" preset must not declare agents; found: ${declared.join(", ")}`);
    }
    return preset;
  }

  const expected = new Set(agentNames);
  const declared = new Set(Object.keys(preset.agents));
  const missing = [...expected].filter((agent) => !declared.has(agent)).sort();
  const unknown = [...declared].filter((agent) => !expected.has(agent)).sort();
  if (missing.length > 0 || unknown.length > 0) {
    const parts: string[] = [];
    if (missing.length > 0) {
      parts.push(`missing agents: ${missing.join(", ")}`);
    }
    if (unknown.length > 0) {
      parts.push(`unknown agents: ${unknown.join(", ")}`);
    }
    throw new Error(`Preset "${name}" does not cover the installed agents (${parts.join("; ")})`);
  }

  return preset;
}
