import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";

import {
  inspectAgentModels,
  planAgentModels,
  type AgentModelPlan,
} from "./config-merge.js";
import { composeModelReference, NO_PRESET, type Preset, type PresetEntry } from "./presets.js";

/**
 * Ownership record for the models HyperFlow writes into the host configuration.
 *
 * The record exists because a config value alone cannot say whether HyperFlow
 * wrote it or the user did. A value that equals the record is HyperFlow's and
 * follows the preset; anything else is a user override and is preserved.
 */

export const AGENT_MODELS_PATH = ".hyperflow/agent-models.json";

export const AgentModelEntrySchema = z.object({
  model: z.string().min(1),
  variant: z.string().min(1).optional(),
}).strict();

export const AgentModelRecordSchema = z.object({
  version: z.literal(1),
  preset: z.string().min(1),
  agents: z.record(z.string(), AgentModelEntrySchema),
}).strict();

export type AgentModelEntry = z.infer<typeof AgentModelEntrySchema>;
export type AgentModelRecord = z.infer<typeof AgentModelRecordSchema>;

export async function readAgentModelRecord(root: string): Promise<AgentModelRecord | null> {
  try {
    const raw: unknown = JSON.parse(await readFile(join(root, AGENT_MODELS_PATH), "utf8"));
    return AgentModelRecordSchema.parse(raw);
  } catch {
    return null;
  }
}

export interface AgentModelMergeInput {
  root: string;
  preset: Preset;
  presetName: string;
  agentNames: readonly string[];
}

export interface AgentModelMergePlan {
  configPlan: AgentModelPlan;
  nextRecord: AgentModelRecord;
  desired: Record<string, string | null>;
  effective: Record<string, string>;
  recordChanged: boolean;
}

export async function planAgentModelMerge(input: AgentModelMergeInput): Promise<AgentModelMergePlan> {
  const record = await readAgentModelRecord(input.root);
  const current = (await inspectAgentModels(input.root)).models;
  const desired: Record<string, string | null> = {};
  const effective: Record<string, string> = {};
  const owned: Record<string, PresetEntry> = {};

  for (const agent of input.agentNames) {
    const now = current[agent] ?? null;
    const recordedEntry = record?.agents[agent];
    const recorded = recordedEntry === undefined ? null : composeModelReference(recordedEntry);

    if (input.presetName === NO_PRESET) {
      if (now !== null && recorded !== null && now === recorded) {
        desired[agent] = null;
      } else if (now !== null) {
        desired[agent] = now;
        effective[agent] = now;
      }
      continue;
    }

    const presetEntry = input.preset.agents[agent];
    if (presetEntry === undefined) {
      continue;
    }
    const presetReference = composeModelReference(presetEntry);

    if (now === null || (recorded !== null && now === recorded)) {
      desired[agent] = presetReference;
      effective[agent] = presetReference;
      owned[agent] = presetEntry;
      continue;
    }

    // A value nobody recorded as ours is the user's override. Keep the previous
    // record entry, when there is one, so later installs keep recognising it.
    desired[agent] = now;
    effective[agent] = now;
  }

  if (input.presetName !== NO_PRESET) {
    for (const agent of input.agentNames) {
      const recordedEntry = record?.agents[agent];
      if (owned[agent] === undefined && recordedEntry !== undefined) {
        owned[agent] = recordedEntry;
      }
    }
  }

  const nextRecord: AgentModelRecord = { version: 1, preset: input.presetName, agents: owned };
  return {
    configPlan: await planAgentModels(input.root, desired),
    nextRecord,
    desired,
    effective,
    recordChanged: JSON.stringify(record) !== JSON.stringify(nextRecord),
  };
}

export async function writeAgentModelRecord(root: string, record: AgentModelRecord, dryRun = false): Promise<string> {
  const path = join(root, AGENT_MODELS_PATH);
  if (!dryRun) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  }
  return AGENT_MODELS_PATH;
}
