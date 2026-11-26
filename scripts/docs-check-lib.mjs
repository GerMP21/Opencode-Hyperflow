import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Pure checks used by `scripts/check-docs.mjs`.
 *
 * Kept in a separate module so a test can plant a stale marker, a broken link,
 * or a wrong schema version and prove the check notices without building a
 * whole documentation fixture.
 */

const STALE_MARKERS = [
  /Not yet shipped/i,
  /will have once the change/i,
  /The released package is a V1-era/i
];

export function findStaleMarkers(content) {
  return STALE_MARKERS.filter((pattern) => pattern.test(content)).map((pattern) => pattern.source);
}

export function findBrokenLinks(rootDir, page, content) {
  const broken = [];
  const body = content.replace(/```[\s\S]*?```/g, "");
  for (const match of body.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const target = match[1];
    if (target === undefined || target === "" || target.startsWith("#") || /^[a-z]+:/i.test(target)) {
      continue;
    }
    const pathPart = target.split("#")[0];
    if (pathPart === undefined || pathPart === "") continue;
    const resolved = join(rootDir, dirname(page), pathPart);
    if (!existsSync(resolved)) broken.push({ page, target });
  }
  return broken;
}

export function schemaVersionFromSource(source) {
  const match = /CURRENT_SCHEMA_VERSION\s*=\s*(\d+)/.exec(source);
  return match?.[1] === undefined ? null : Number.parseInt(match[1], 10);
}

export function documentedSchemaVersion(markdown) {
  const match = /Schema version\s+(\d+)/i.exec(markdown);
  return match?.[1] === undefined ? null : Number.parseInt(match[1], 10);
}

export function approvalKindsFromSource(source) {
  const enumMatch = /ApprovalKindSchema\s*=\s*z\.enum\(\[([\s\S]*?)\]\)/.exec(source);
  if (enumMatch?.[1] === undefined) return [];
  return [...enumMatch[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]).filter((value) => typeof value === "string");
}

export function missingApprovalKinds(markdown, kinds) {
  return kinds.filter((kind) => !markdown.includes(`\`${kind}\``) && !markdown.includes(kind));
}

/** The changelog section for the current tree: Unreleased, else the newest version. */
export function changelogCurrentSection(markdown) {
  const start = /^## \[Unreleased\][^\n]*$/m.exec(markdown) ?? /^## \[[^\]]+\][^\n]*$/m.exec(markdown);
  if (start === null) return "";
  const rest = markdown.slice(start.index + start[0].length);
  const next = /^## \[/m.exec(rest);
  return rest.slice(0, next?.index ?? rest.length).trim();
}

export function claimedSchemaVersion(section) {
  const match = /schema\s+v(?:ersion\s+)?(\d+)/i.exec(section);
  return match?.[1] === undefined ? null : Number.parseInt(match[1], 10);
}

export function claimedToolCount(section) {
  const match = /(\d+)\s+tools?\b/i.exec(section);
  return match?.[1] === undefined ? null : Number.parseInt(match[1], 10);
}

export function futureTenseClaims(section) {
  return [...section.matchAll(/\b(is planned|will contain|will be built|will ship)\b/gi)].map((match) => (match[1] ?? "").toLowerCase());
}

export function registryEntryCount(source) {
  return (source.match(/\bentry\("/g) ?? []).length;
}

/** Every tool name declared in the registry table. */
export function registryToolNames(source) {
  return [...source.matchAll(/\bentry\("([a-z0-9_]+)"/g)].map((match) => match[1]);
}

/** The sixteen evaluated gate ids, read from the schema array. */
export function gateIdsFromSource(source) {
  const block = /export const gateIds = \[([\s\S]*?)\] as const;/.exec(source);
  return block?.[1] === undefined ? [] : [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

/** The package commands the parser accepts. */
export function cliCommandsFromSource(source) {
  const block = /export const COMMANDS = \[([\s\S]*?)\] as const;/.exec(source);
  return block?.[1] === undefined ? [] : [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

/** The boolean and value flags the parser accepts. */
export function cliFlagsFromSource(source) {
  const read = (name) => {
    const block = new RegExp(`const ${name} = new Set\\(\\[([\\s\\S]*?)\\]\\);`).exec(source);
    return block?.[1] === undefined ? [] : [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  };
  return { flags: read("FLAG_OPTIONS"), values: read("VALUE_OPTIONS") };
}

/** Gate identifiers presented in the README's quality-gate table. */
export function documentedGateIds(markdown) {
  const section = /## Quality gates[\s\S]*?(?=\n## )/.exec(markdown)?.[0] ?? "";
  return [...section.matchAll(/^\|\s*`([A-Za-z0-9]+)`/gm)].map((match) => match[1]);
}

/** Every `opencode-hyperflow <command> --flag` occurrence in operator documentation. */
export function documentedCliFlags(markdown) {
  const found = [];
  for (const match of markdown.matchAll(/`?opencode-hyperflow\s+([a-z][a-z-]*)([^`\n]*)/g)) {
    const command = match[1];
    const rest = match[2] ?? "";
    for (const flag of rest.matchAll(/--([a-z][a-z-]*)/g)) found.push({ command, flag: flag[1] });
  }
  const unique = new Map(found.map((entry) => [`${entry.command}:${entry.flag}`, entry]));
  return [...unique.values()];
}

/** The gate total stated beside `quality-gates.json` in the tree descriptor. */
export function documentedSeededGateCount(markdown) {
  const match = /quality-gates\.json\s+#[^\n]*?(\d+)\s+gates?/i.exec(markdown);
  return match?.[1] === undefined ? null : Number.parseInt(match[1], 10);
}

/** The number of gate entries the installer seeds: the schema gates plus the browser gate. */
export function seededGateCount(schemaGateIds) {
  return schemaGateIds.length + 1;
}
