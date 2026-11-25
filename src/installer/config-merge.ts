import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

/**
 * Comment-preserving OpenCode configuration editing.
 *
 * The host configuration is JSON or JSONC. Re-serialising it would discard
 * comments and formatting, so every change here is a textual splice: the file
 * is scanned to find the top-level object and its values, then the smallest
 * possible span is replaced. The result is validated by parsing it (with
 * comments stripped) whenever the original was parseable.
 */

export const PLUGIN_DIRECTORY = ".opencode/plugins/hyperflow";
export const PLUGIN_PACKAGE_NAME = "opencode-hyperflow";
export const PLUGIN_IDENTITY = "hyperflow";

const CONFIG_CANDIDATES = [
  "opencode.json",
  "opencode.jsonc",
  ".opencode/opencode.json",
  ".opencode/opencode.jsonc",
  ".opencode/config.json",
  ".opencode/config.jsonc",
  "config.json",
  "config.jsonc",
] as const;

export type PluginRegistrationKey = "plugins" | "plugin";

export interface PluginRegistration {
  key: PluginRegistrationKey;
  value: string;
  index: number;
}

export interface PluginConfigInspection {
  configPath: string | null;
  registrations: PluginRegistration[];
  hasLegacyKey: boolean;
  hasPluginsKey: boolean;
  duplicateCount: number;
}

export type PluginConfigStatus = "created" | "added" | "migrated" | "present" | "deduplicated" | "updated";

export interface PluginConfigPlan {
  configPath: string;
  status: PluginConfigStatus;
  changed: boolean;
  before: string | null;
  after: string;
}

export interface PluginRemovalPlan {
  configPath: string | null;
  removed: number;
  changed: boolean;
  before: string | null;
  after: string | null;
}

interface PropertySpan {
  key: string;
  start: number;
  keyTextStart: number;
  keyTextEnd: number;
  valueStart: number;
  valueEnd: number;
}

interface RootObject {
  open: number;
  close: number;
  properties: PropertySpan[];
}

type ObjectSpan = RootObject;

interface ElementSpan {
  start: number;
  end: number;
}

interface Edit {
  start: number;
  end: number;
  replacement: string;
}

export function isHyperflowPluginValue(value: string): boolean {
  const normalised = value.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+$/, "");
  if (normalised === PLUGIN_PACKAGE_NAME || normalised === "@opencode-hyperflow/plugin") {
    return true;
  }
  if (normalised.endsWith(`/${PLUGIN_PACKAGE_NAME}`)) {
    return true;
  }
  return normalised === "hyperflow" || normalised.endsWith("/hyperflow");
}

export function isDirectoryPluginValue(value: string, entry = PLUGIN_DIRECTORY): boolean {
  const normalised = value.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+$/, "");
  return normalised === entry;
}

export async function findOpenCodeConfig(root: string): Promise<string | null> {
  for (const candidate of CONFIG_CANDIDATES) {
    const path = join(root, candidate);
    try {
      await readFile(path, "utf8");
      return path;
    } catch (error) {
      if (!isFileNotFoundError(error)) {
        throw error;
      }
    }
  }
  return null;
}

export function defaultConfigPath(root: string): string {
  if (basename(root) === "opencode") {
    return join(root, "config.json");
  }
  return join(root, "opencode.json");
}

export async function inspectPluginRegistration(root: string): Promise<PluginConfigInspection> {
  const configPath = await findOpenCodeConfig(root);
  if (configPath === null) {
    return { configPath: null, registrations: [], hasLegacyKey: false, hasPluginsKey: false, duplicateCount: 0 };
  }
  const text = await readFile(configPath, "utf8");
  return inspectRegistrationText(text, configPath);
}

export function inspectRegistrationText(text: string, configPath: string | null): PluginConfigInspection {
  const root = scanRootObject(text);
  const registrations: PluginRegistration[] = [];
  let hasLegacyKey = false;
  let hasPluginsKey = false;
  if (root !== null) {
    for (const property of root.properties) {
      if (property.key !== "plugins" && property.key !== "plugin") {
        continue;
      }
      hasPluginsKey ||= property.key === "plugins";
      hasLegacyKey ||= property.key === "plugin";
      const elements = scanArrayElements(text, property.valueStart, property.valueEnd);
      elements.forEach((element, index) => {
        const value = stringValue(text, element);
        if (value !== null && isHyperflowPluginValue(value)) {
          registrations.push({ key: property.key as PluginRegistrationKey, value, index });
        }
      });
    }
  }
  return {
    configPath,
    registrations,
    hasLegacyKey,
    hasPluginsKey,
    duplicateCount: Math.max(0, registrations.length - 1),
  };
}

export async function planPluginRegistration(root: string, entry = PLUGIN_DIRECTORY): Promise<PluginConfigPlan> {
  const existing = await findOpenCodeConfig(root);
  const configPath = existing ?? defaultConfigPath(root);
  const before = existing === null ? null : await readFile(existing, "utf8");
  const planned = planRegistrationText(before, entry);
  return {
    configPath,
    status: planned.status,
    changed: before === null || planned.changed,
    before,
    after: planned.after,
  };
}

export async function writePluginRegistration(plan: PluginConfigPlan): Promise<void> {
  if (!plan.changed) {
    return;
  }
  await mkdir(dirname(plan.configPath), { recursive: true });
  await writeFile(plan.configPath, plan.after, "utf8");
}

export function planRegistrationText(
  text: string | null,
  entry = PLUGIN_DIRECTORY,
): { after: string; status: PluginConfigStatus; changed: boolean } {
  if (text === null || text.trim() === "") {
    const after = `{\n  "plugins": [${JSON.stringify(entry)}]\n}\n`;
    return { after, status: "created", changed: true };
  }

  const root = scanRootObject(text);
  if (root === null) {
    throw new Error("OpenCode configuration is not a JSON object; refusing to rewrite it");
  }

  const plugins = root.properties.find((property) => property.key === "plugins");
  const legacy = root.properties.find((property) => property.key === "plugin");
  const edits: Edit[] = [];
  let status: PluginConfigStatus = "present";

  const pluginElements = plugins === undefined ? [] : scanArrayElements(text, plugins.valueStart, plugins.valueEnd);
  const pluginValues = pluginElements.map((element) => stringValue(text, element));
  const legacyElements = legacy === undefined ? [] : scanArrayElements(text, legacy.valueStart, legacy.valueEnd);
  const legacyValues = legacyElements.map((element) => stringValue(text, element));

  if (plugins !== undefined) {
    const matches = pluginValues.map((value, index) => (value !== null && isHyperflowPluginValue(value) ? index : -1))
      .filter((index) => index >= 0);
    const duplicates = matches.length > 1;
    const keep = matches[0];

    if (keep === undefined) {
      status = legacy !== undefined && legacyValues.some((value) => value !== null && isHyperflowPluginValue(value))
        ? "migrated"
        : "added";
      const appended = appendElementsEdit(text, plugins, pluginElements, [entry]);
      if (appended !== null) {
        edits.push(appended);
      }
    } else {
      for (const duplicate of matches.slice(1)) {
        edits.push(removeElementEdit(pluginElements, duplicate));
      }
      if (pluginValues[keep] !== entry) {
        edits.push({ start: pluginElements[keep]!.start, end: pluginElements[keep]!.end, replacement: JSON.stringify(entry) });
        status = "updated";
      }
      if (duplicates) {
        status = "deduplicated";
      }
    }

    if (legacy !== undefined) {
      const movedValues = legacyValues.filter((value): value is string => value !== null && !isHyperflowPluginValue(value));
      const missing = movedValues.filter((value) => !pluginValues.includes(value));
      const appended = appendElementsEdit(text, plugins, pluginElements, missing);
      if (appended !== null) {
        edits.push(appended);
      }
      edits.push(removePropertyEdit(root, legacy));
      if (status === "present" || status === "updated") {
        status = "migrated";
      }
    }
  } else if (legacy !== undefined) {
    edits.push({ start: legacy.keyTextStart, end: legacy.keyTextEnd, replacement: "plugins" });
    const matches = legacyValues.map((value, index) => (value !== null && isHyperflowPluginValue(value) ? index : -1))
      .filter((index) => index >= 0);
    const keep = matches[0];
    if (keep === undefined) {
      const appended = appendElementsEdit(text, legacy, legacyElements, [entry]);
      if (appended !== null) {
        edits.push(appended);
      }
    } else {
      for (const duplicate of matches.slice(1)) {
        edits.push(removeElementEdit(legacyElements, duplicate));
      }
      if (legacyValues[keep] !== entry) {
        edits.push({ start: legacyElements[keep]!.start, end: legacyElements[keep]!.end, replacement: JSON.stringify(entry) });
      }
    }
    status = "migrated";
  } else {
    edits.push(insertPropertyEdit(root, text, entry));
    status = "added";
  }

  const after = applyEdits(text, edits);
  validateEdit(text, after);
  return { after, status, changed: after !== text };
}

export async function planPluginRemoval(root: string): Promise<PluginRemovalPlan> {
  const configPath = await findOpenCodeConfig(root);
  if (configPath === null) {
    return { configPath: null, removed: 0, changed: false, before: null, after: null };
  }
  const before = await readFile(configPath, "utf8");
  const planned = planRemovalText(before);
  return { configPath, removed: planned.removed, changed: planned.changed, before, after: planned.after };
}

export async function writePluginRemoval(plan: PluginRemovalPlan): Promise<void> {
  if (!plan.changed || plan.configPath === null || plan.after === null) {
    return;
  }
  await writeFile(plan.configPath, plan.after, "utf8");
}

/**
 * Removes an `"agents": {}` property left behind after the model entries are
 * deleted. The rest of the file keeps its formatting.
 */
export function planEmptyAgentsRemoval(text: string): { after: string; changed: boolean } {
  const root = scanRootObject(text);
  if (root === null) return { after: text, changed: false };
  const property = root.properties.find(
    (candidate) => candidate.key === "agents" && /^\{\s*\}$/.test(text.slice(candidate.valueStart, candidate.valueEnd))
  );
  if (property === undefined) return { after: text, changed: false };
  return { after: applyEdits(text, [removePropertyEdit(root, property)]), changed: true };
}

export function planRemovalText(text: string): { after: string; removed: number; changed: boolean } {
  const root = scanRootObject(text);
  if (root === null) {
    return { after: text, removed: 0, changed: false };
  }

  const edits: Edit[] = [];
  let removed = 0;
  for (const property of root.properties) {
    if (property.key !== "plugins" && property.key !== "plugin") {
      continue;
    }
    const elements = scanArrayElements(text, property.valueStart, property.valueEnd);
    const matches = elements.map((element, index) => {
      const value = stringValue(text, element);
      return value !== null && isHyperflowPluginValue(value) ? index : -1;
    }).filter((index) => index >= 0);
    if (matches.length === 0) {
      continue;
    }
    removed += matches.length;
    if (matches.length === elements.length) {
      edits.push(removePropertyEdit(root, property));
      continue;
    }
    for (const index of matches) {
      edits.push(removeElementEdit(elements, index));
    }
  }

  if (edits.length === 0) {
    return { after: text, removed: 0, changed: false };
  }
  const after = applyEdits(text, edits);
  validateEdit(text, after);
  return { after, removed, changed: after !== text };
}

// ---------------------------------------------------------------------------
// Agent model assignment
// ---------------------------------------------------------------------------

export interface AgentModelsInspection {
  configPath: string | null;
  models: Record<string, string>;
}

export interface AgentModelPlan {
  configPath: string;
  before: string | null;
  after: string;
  changed: boolean;
}

/** Accepts a model string or the expanded `{ providerID, model, variant }` form. */
export function normalizeModelReference(value: unknown): string | null {
  if (typeof value === "string" && value.trim() !== "") {
    return value;
  }
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    if (typeof record.providerID === "string" && typeof record.model === "string") {
      const base = `${record.providerID}/${record.model}`;
      return typeof record.variant === "string" ? `${base}#${record.variant}` : base;
    }
  }
  return null;
}

export function inspectAgentModelsText(text: string): Record<string, string> {
  const root = scanRootObject(text);
  if (root === null) {
    return {};
  }
  const agentsProperty = root.properties.find((property) => property.key === "agents");
  if (agentsProperty === undefined) {
    return {};
  }
  const agentsObject = scanObjectAt(text, agentsProperty.valueStart);
  if (agentsObject === null) {
    return {};
  }
  const models: Record<string, string> = {};
  for (const property of agentsObject.properties) {
    const agentObject = scanObjectAt(text, property.valueStart);
    if (agentObject === null) {
      continue;
    }
    const modelProperty = agentObject.properties.find((entry) => entry.key === "model");
    if (modelProperty === undefined) {
      continue;
    }
    const normalized = normalizeModelReference(parsePropertyValue(text, modelProperty));
    if (normalized !== null) {
      models[property.key] = normalized;
    }
  }
  return models;
}

export async function inspectAgentModels(root: string): Promise<AgentModelsInspection> {
  const configPath = await findOpenCodeConfig(root);
  if (configPath === null) {
    return { configPath: null, models: {} };
  }
  return { configPath, models: inspectAgentModelsText(await readFile(configPath, "utf8")) };
}

export async function planAgentModels(root: string, desired: Record<string, string | null>): Promise<AgentModelPlan> {
  const existing = await findOpenCodeConfig(root);
  const configPath = existing ?? defaultConfigPath(root);
  const before = existing === null ? null : await readFile(existing, "utf8");
  const planned = planAgentModelsText(before, desired);
  return { configPath, before, after: planned.after, changed: planned.changed };
}

export async function writeAgentModels(plan: AgentModelPlan): Promise<void> {
  if (!plan.changed) {
    return;
  }
  await mkdir(dirname(plan.configPath), { recursive: true });
  await writeFile(plan.configPath, plan.after, "utf8");
}

export function planAgentModelsText(
  text: string | null,
  desired: Record<string, string | null>,
): { after: string; changed: boolean } {
  const entries = Object.entries(desired);
  const hasWrites = entries.some(([, value]) => value !== null);

  if (text === null || text.trim() === "") {
    if (!hasWrites) {
      return { after: text ?? "", changed: false };
    }
    return { after: `${JSON.stringify({ agents: agentObjects(entries) }, null, 2)}\n`, changed: true };
  }

  const root = scanRootObject(text);
  if (root === null) {
    throw new Error("OpenCode configuration is not a JSON object; refusing to rewrite it");
  }

  const edits: Edit[] = [];
  const agentsProperty = root.properties.find((property) => property.key === "agents");
  if (agentsProperty === undefined) {
    if (!hasWrites) {
      return { after: text, changed: false };
    }
    const indent = root.properties.length > 0 ? indentOfLineAt(text, root.properties[0]!.start) : "  ";
    const propertyText = `"agents": ${indentBlock(JSON.stringify(agentObjects(entries), null, 2), indent)}`;
    edits.push(insertPropertiesEdit(text, root, [propertyText], indent, ""));
    const after = applyEdits(text, edits);
    validateEdit(text, after);
    return { after, changed: after !== text };
  }

  const agentsObject = scanObjectAt(text, agentsProperty.valueStart);
  if (agentsObject === null) {
    throw new Error('The OpenCode "agents" value is not an object');
  }

  const agentInsertions: string[] = [];
  const agentRemovals: PropertySpan[] = [];
  for (const [agent, value] of entries) {
    if (value === null) {
      const agentProperty = agentsObject.properties.find((property) => property.key === agent);
      if (agentProperty === undefined) {
        continue;
      }
      const agentObject = scanObjectAt(text, agentProperty.valueStart);
      if (agentObject === null) {
        continue;
      }
      const modelProperty = agentObject.properties.find((property) => property.key === "model");
      if (modelProperty === undefined) {
        continue;
      }
      if (agentObject.properties.length === 1) {
        agentRemovals.push(agentProperty);
      } else {
        edits.push(...removePropertiesFrom(agentObject, [modelProperty]));
      }
      continue;
    }
    setAgentModel(text, agentsObject, agent, value, edits, agentInsertions);
  }
  edits.push(...removePropertiesFrom(agentsObject, agentRemovals));
  if (agentInsertions.length > 0) {
    const indent = agentsObject.properties.length > 0
      ? indentOfLineAt(text, agentsObject.properties[0]!.start)
      : `${indentOfLineAt(text, agentsObject.open)}  `;
    edits.push(insertPropertiesEdit(text, agentsObject, agentInsertions, indent, indentOfLineAt(text, agentsObject.open)));
  }

  if (edits.length === 0) {
    return { after: text, changed: false };
  }
  const after = applyEdits(text, edits);
  validateEdit(text, after);
  return { after, changed: after !== text };
}

function agentObjects(entries: Array<[string, string | null]>): Record<string, { model: string }> {
  const agents: Record<string, { model: string }> = {};
  for (const [agent, value] of entries) {
    if (value !== null) {
      agents[agent] = { model: value };
    }
  }
  return agents;
}

function parsePropertyValue(text: string, property: PropertySpan): unknown {
  try {
    return JSON.parse(text.slice(property.valueStart, property.valueEnd)) as unknown;
  } catch {
    return null;
  }
}

function setAgentModel(
  text: string,
  agentsObject: ObjectSpan,
  agent: string,
  model: string,
  edits: Edit[],
  insertions: string[],
): void {
  const agentProperty = agentsObject.properties.find((property) => property.key === agent);
  const entryText = `{ "model": ${JSON.stringify(model)} }`;
  if (agentProperty === undefined) {
    insertions.push(`"${agent}": ${entryText}`);
    return;
  }
  const agentObject = scanObjectAt(text, agentProperty.valueStart);
  if (agentObject === null) {
    edits.push({ start: agentProperty.valueStart, end: agentProperty.valueEnd, replacement: entryText });
    return;
  }
  const modelProperty = agentObject.properties.find((property) => property.key === "model");
  if (modelProperty === undefined) {
    const indent = agentObject.properties.length > 0
      ? indentOfLineAt(text, agentObject.properties[0]!.start)
      : `${indentOfLineAt(text, agentObject.open)}  `;
    edits.push(insertPropertiesEdit(text, agentObject, [`"model": ${JSON.stringify(model)}`], indent, indentOfLineAt(text, agentObject.open)));
    return;
  }
  if (text.slice(modelProperty.valueStart, modelProperty.valueEnd) !== JSON.stringify(model)) {
    edits.push({ start: modelProperty.valueStart, end: modelProperty.valueEnd, replacement: JSON.stringify(model) });
  }
}

function removePropertiesFrom(object: ObjectSpan, properties: readonly PropertySpan[]): Edit[] {
  const indices = properties
    .map((property) => object.properties.indexOf(property))
    .filter((index) => index >= 0)
    .sort((left, right) => left - right);
  if (indices.length === 0) {
    return [];
  }
  if (indices.length === object.properties.length) {
    return [{ start: object.open + 1, end: object.close, replacement: "" }];
  }

  const edits: Edit[] = [];
  let cursor = 0;
  while (cursor < indices.length) {
    const start = indices[cursor]!;
    let end = start;
    while (cursor + 1 < indices.length && indices[cursor + 1] === end + 1) {
      cursor += 1;
      end = indices[cursor]!;
    }
    if (end === object.properties.length - 1) {
      edits.push({ start: object.properties[start - 1]!.valueEnd, end: object.properties[end]!.valueEnd, replacement: "" });
    } else {
      edits.push({ start: object.properties[start]!.start, end: object.properties[end + 1]!.start, replacement: "" });
    }
    cursor += 1;
  }
  return edits;
}

function insertPropertiesEdit(
  text: string,
  object: ObjectSpan,
  propertyTexts: readonly string[],
  indent: string,
  closeIndent: string,
): Edit {
  if (object.properties.length === 0) {
    const body = propertyTexts.join(`,\n${indent}`);
    return { start: object.open + 1, end: object.close, replacement: `\n${indent}${body}\n${closeIndent}` };
  }
  const last = object.properties[object.properties.length - 1]!;
  const between = text.slice(last.valueEnd, object.close);
  const separator = between.includes("\n") ? `\n${indent}` : " ";
  return { start: last.valueEnd, end: last.valueEnd, replacement: `,${separator}${propertyTexts.join(`,${separator}`)}` };
}

function indentBlock(text: string, indent: string): string {
  return text.split("\n").map((line, index) => (index === 0 ? line : `${indent}${line}`)).join("\n");
}

// ---------------------------------------------------------------------------
// Scanning
// ---------------------------------------------------------------------------

function scanRootObject(text: string): RootObject | null {
  return scanObjectAt(text, 0);
}

function scanObjectAt(text: string, from: number): ObjectSpan | null {
  const start = skipWhitespaceAndComments(text, from);
  if (text[start] !== "{") {
    return null;
  }

  const properties: PropertySpan[] = [];
  let index = start + 1;
  while (index < text.length) {
    index = skipWhitespaceAndComments(text, index);
    const character = text[index];
    if (character === undefined) {
      break;
    }
    if (character === "}") {
      return { open: start, close: index, properties };
    }
    if (character === ",") {
      index += 1;
      continue;
    }
    if (character !== "\"") {
      throw new Error(`Unexpected token in OpenCode configuration at offset ${String(index)}`);
    }
    const keyEnd = scanStringEnd(text, index);
    const key = JSON.parse(text.slice(index, keyEnd)) as string;
    const keyStart = index;
    const keyTextStart = index + 1;
    const keyTextEnd = keyEnd - 1;
    index = skipWhitespaceAndComments(text, keyEnd);
    if (text[index] !== ":") {
      throw new Error(`Expected ":" after configuration key "${key}"`);
    }
    index = skipWhitespaceAndComments(text, index + 1);
    const valueStart = index;
    const valueEnd = scanValueEnd(text, index);
    properties.push({ key, start: keyStart, keyTextStart, keyTextEnd, valueStart, valueEnd });
    index = valueEnd;
  }

  throw new Error("Unterminated OpenCode configuration object");
}

function scanArrayElements(text: string, valueStart: number, valueEnd: number): ElementSpan[] {
  if (text[valueStart] !== "[") {
    return [];
  }
  const close = valueEnd - 1;
  const elements: ElementSpan[] = [];
  let index = valueStart + 1;
  while (index < close) {
    index = skipWhitespaceAndComments(text, index);
    if (index >= close) {
      break;
    }
    if (text[index] === ",") {
      index += 1;
      continue;
    }
    const start = index;
    const end = scanValueEnd(text, index);
    elements.push({ start, end });
    index = end;
  }
  return elements;
}

function scanValueEnd(text: string, index: number): number {
  const character = text[index];
  if (character === "\"") {
    return scanStringEnd(text, index);
  }
  if (character === "{" || character === "[") {
    const close = character === "{" ? "}" : "]";
    let depth = 0;
    let cursor = index;
    while (cursor < text.length) {
      const current = text[cursor];
      if (current === "\"") {
        cursor = scanStringEnd(text, cursor);
        continue;
      }
      if (current === "/" && text[cursor + 1] === "/") {
        cursor += 2;
        while (cursor < text.length && text[cursor] !== "\n") {
          cursor += 1;
        }
        continue;
      }
      if (current === "/" && text[cursor + 1] === "*") {
        cursor += 2;
        while (cursor < text.length && !(text[cursor] === "*" && text[cursor + 1] === "/")) {
          cursor += 1;
        }
        cursor += 2;
        continue;
      }
      if (current === character) {
        depth += 1;
      } else if (current === close) {
        depth -= 1;
        if (depth === 0) {
          return cursor + 1;
        }
      }
      cursor += 1;
    }
    throw new Error("Unterminated value in OpenCode configuration");
  }

  let cursor = index;
  while (cursor < text.length && !",}] \t\n\r".includes(text[cursor] ?? "")) {
    cursor += 1;
  }
  return cursor;
}

function scanStringEnd(text: string, index: number): number {
  let cursor = index + 1;
  while (cursor < text.length) {
    if (text[cursor] === "\\") {
      cursor += 2;
      continue;
    }
    if (text[cursor] === "\"") {
      return cursor + 1;
    }
    cursor += 1;
  }
  throw new Error("Unterminated string in OpenCode configuration");
}

function skipWhitespaceAndComments(text: string, index: number): number {
  let cursor = index;
  while (cursor < text.length) {
    const character = text[cursor];
    if (character === " " || character === "\t" || character === "\n" || character === "\r") {
      cursor += 1;
      continue;
    }
    if (character === "/" && text[cursor + 1] === "/") {
      cursor += 2;
      while (cursor < text.length && text[cursor] !== "\n") {
        cursor += 1;
      }
      continue;
    }
    if (character === "/" && text[cursor + 1] === "*") {
      cursor += 2;
      while (cursor < text.length && !(text[cursor] === "*" && text[cursor + 1] === "/")) {
        cursor += 1;
      }
      cursor += 2;
      continue;
    }
    break;
  }
  return cursor;
}

// ---------------------------------------------------------------------------
// Editing
// ---------------------------------------------------------------------------

function stringValue(text: string, element: ElementSpan): string | null {
  const raw = text.slice(element.start, element.end);
  if (!raw.startsWith("\"")) {
    return null;
  }
  try {
    return JSON.parse(raw) as string;
  } catch {
    return null;
  }
}

function appendElementsEdit(
  text: string,
  property: PropertySpan,
  elements: readonly ElementSpan[],
  values: readonly string[],
): Edit | null {
  if (values.length === 0) {
    return null;
  }
  const literals = values.map((value) => JSON.stringify(value));
  if (elements.length === 0) {
    return {
      start: property.valueStart + 1,
      end: property.valueEnd - 1,
      replacement: literals.join(", "),
    };
  }

  const last = elements[elements.length - 1]!;
  const closeBracket = property.valueEnd - 1;
  const between = text.slice(last.end, closeBracket);
  const multiline = between.includes("\n");
  const indent = indentOfLineAt(text, last.start);
  const separator = multiline ? `\n${indent}` : " ";
  return {
    start: last.end,
    end: last.end,
    replacement: `,${separator}${literals.join(`,${separator}`)}`,
  };
}

function removeElementEdit(elements: readonly ElementSpan[], index: number): Edit {
  const element = elements[index]!;
  if (index < elements.length - 1) {
    return { start: element.start, end: elements[index + 1]!.start, replacement: "" };
  }
  if (index > 0) {
    return { start: elements[index - 1]!.end, end: element.end, replacement: "" };
  }
  return { start: element.start, end: element.end, replacement: "" };
}

function removePropertyEdit(root: RootObject, property: PropertySpan): Edit {
  return removePropertyFrom(root, property);
}

function removePropertyFrom(object: ObjectSpan, property: PropertySpan): Edit {
  const index = object.properties.indexOf(property);
  if (index < object.properties.length - 1) {
    return { start: property.start, end: object.properties[index + 1]!.start, replacement: "" };
  }
  if (index > 0) {
    return { start: object.properties[index - 1]!.valueEnd, end: property.valueEnd, replacement: "" };
  }
  return { start: property.start, end: property.valueEnd, replacement: "" };
}

function insertPropertyEdit(root: RootObject, text: string, entry: string): Edit {
  const propertyText = `"plugins": [${JSON.stringify(entry)}]`;
  const indent = root.properties.length > 0 ? indentOfLineAt(text, root.properties[0]!.start) : "  ";
  const inner = text.slice(root.open + 1, root.close);
  if (inner.trim() === "") {
    return { start: root.open + 1, end: root.close, replacement: `\n${indent}${propertyText}\n` };
  }
  return { start: root.open + 1, end: root.open + 1, replacement: `\n${indent}${propertyText},` };
}

function indentOfLineAt(text: string, position: number): string {
  const lineStart = text.lastIndexOf("\n", position - 1) + 1;
  const prefix = text.slice(lineStart, position);
  const match = /^[ \t]*/.exec(prefix);
  return match?.[0] ?? "";
}

function applyEdits(text: string, edits: readonly Edit[]): string {
  const merged: Edit[] = [];
  for (const edit of [...edits].sort((left, right) => left.start - right.start)) {
    const previous = merged[merged.length - 1];
    if (previous !== undefined && previous.replacement === "" && edit.replacement === "" && edit.start <= previous.end) {
      previous.end = Math.max(previous.end, edit.end);
      continue;
    }
    merged.push({ ...edit });
  }

  let result = text;
  for (const edit of merged.sort((left, right) => right.start - left.start)) {
    result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end);
  }
  return result;
}

function validateEdit(before: string, after: string): void {
  const beforeStripped = stripComments(before);
  let beforeValid = true;
  try {
    JSON.parse(beforeStripped);
  } catch {
    beforeValid = false;
  }
  if (!beforeValid) {
    return;
  }
  try {
    JSON.parse(stripComments(after));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Configuration merge would produce invalid JSON: ${message}`);
  }
}

export function stripJsonComments(text: string): string {
  return stripComments(text);
}

function stripComments(text: string): string {
  let output = "";
  let index = 0;
  while (index < text.length) {
    const character = text[index];
    if (character === "\"") {
      const end = scanStringEnd(text, index);
      output += text.slice(index, end);
      index = end;
      continue;
    }
    if (character === "/" && text[index + 1] === "/") {
      while (index < text.length && text[index] !== "\n") {
        output += " ";
        index += 1;
      }
      continue;
    }
    if (character === "/" && text[index + 1] === "*") {
      const start = index;
      index += 2;
      while (index < text.length && !(text[index] === "*" && text[index + 1] === "/")) {
        index += 1;
      }
      index += 2;
      const length = Math.min(index, text.length) - start;
      output += " ".repeat(Math.max(0, length));
      continue;
    }
    output += character ?? "";
    index += 1;
  }
  return output;
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
