#!/usr/bin/env node

/**
 * Documentation consistency check.
 *
 * Verifies that the documentation set describes the same system the repository
 * actually ships, and that every documentation page carries the release
 * banner and the closing sections that keep the shipped state and the target
 * state visibly distinct.
 *
 * Run: npm run docs:check
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  approvalKindsFromSource,
  changelogCurrentSection,
  claimedSchemaVersion,
  claimedToolCount,
  cliCommandsFromSource,
  cliFlagsFromSource,
  documentedCliFlags,
  documentedSeededGateCount,
  documentedGateIds,
  documentedSchemaVersion,
  findBrokenLinks,
  findStaleMarkers,
  futureTenseClaims,
  gateIdsFromSource,
  missingApprovalKinds,
  registryEntryCount,
  registryToolNames,
  schemaVersionFromSource,
  seededGateCount
} from "./docs-check-lib.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const packageVersion = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const BANNER = `**Status: ${packageVersion} — HyperFlow v1.0`;
const README_BANNER = BANNER;
const REQUIRED_SECTIONS = ["## Current shipped state", "## See also"];

const EXPECTED = {
  agents: 16,
  commands: 21,
  skills: 37,
};

const DOCUMENTED_SKILL_EXTENSIONS = ["prd-atomization", "tdd-workflow", "workflow-gates"];

const failures = [];

function fail(file, message) {
  failures.push(`${file}: ${message}`);
}

function read(file) {
  return readFileSync(join(root, file), "utf8");
}

function listFiles(directory, extension) {
  const absolute = join(root, directory);
  if (!existsSync(absolute)) return [];
  return readdirSync(absolute)
    .map((entry) => join(directory, entry))
    .filter((entry) => statSync(join(root, entry)).isFile() && entry.endsWith(extension));
}

function listSkillFiles(directory) {
  const absolute = join(root, directory);
  if (!existsSync(absolute)) return [];
  return readdirSync(absolute)
    .filter((entry) => statSync(join(absolute, entry)).isDirectory())
    .map((entry) => join(directory, entry, "SKILL.md"))
    .filter((entry) => existsSync(join(root, entry)));
}

// ---------------------------------------------------------------------------
// 1. Documentation pages carry the banner and the closing sections.
// ---------------------------------------------------------------------------

const documentationPages = [
  "README.md",
  ...listFiles("docs", ".md").filter((file) => !file.includes("opencode_hyperflow_complete_prd") && !file.includes("history/")),
  ...listFiles("examples", ".md"),
];

for (const page of documentationPages) {
  const content = read(page);
  const requiredBanner = page === "README.md" ? README_BANNER : BANNER;
  if (!content.includes(requiredBanner)) {
    fail(page, `missing the status banner ("${requiredBanner}")`);
  }
  for (const section of REQUIRED_SECTIONS) {
    if (!content.includes(section)) {
      fail(page, `missing the closing section "${section}"`);
    }
  }
  for (const marker of findStaleMarkers(content)) {
    fail(page, `still contains the stale marker /${marker}/`);
  }
  for (const broken of findBrokenLinks(root, page, content)) {
    fail(page, `links to a missing target: ${broken.target}`);
  }
}

// The PRD is the requirement source, not a target-state page; it carries its
// own status note instead of the banner.
const prd = "docs/opencode_hyperflow_complete_prd.md";
if (!read(prd).includes("baseline contract for the v1.0 plan")) {
  fail(prd, "missing the status note pointing at the v1.0 change");
}

// ---------------------------------------------------------------------------
// 2. The shipped asset tree matches the documented inventory.
// ---------------------------------------------------------------------------

const agents = listFiles("src/assets/opencode/agents", ".md");
const commands = listFiles("src/assets/opencode/commands", ".md");
const skills = listSkillFiles("src/assets/opencode/skills");

const inventory = { agents: agents.length, commands: commands.length, skills: skills.length };

for (const [kind, expected] of Object.entries(EXPECTED)) {
  if (inventory[kind] !== expected) {
    fail(
      "src/assets/opencode",
      `expected ${String(expected)} ${kind}, found ${String(inventory[kind])}`,
    );
  }
}

// Every shipped asset carries version and status metadata, and none is a stub.
for (const file of [...agents, ...commands, ...skills]) {
  const content = read(file);
  if (!/^version:\s*\S+/m.test(content)) {
    fail(file, "missing the version metadata");
  }
  if (!/^status:\s*(released|v1\.0-target)$/m.test(content)) {
    fail(file, 'missing or invalid status metadata (expected "released" or "v1.0-target")');
  }
  if (/status:\s*scaffolded/.test(content)) {
    fail(file, "is still marked as a scaffold");
  }
  if (/Not implemented/.test(content)) {
    fail(file, "still contains an unimplemented marker");
  }
}

// ---------------------------------------------------------------------------
// 3. The documented inventories match the installed ones.
// ---------------------------------------------------------------------------

/**
 * Counts the data rows of the first table in a document that has a header cell
 * exactly equal to `keyword` — the quick-reference inventory table.
 * Returns null when no such table exists.
 */
function countFirstTableRows(content, keyword) {
  const lines = content.split("\n");
  for (let index = 0; index < lines.length - 1; index += 1) {
    const header = lines[index];
    const separator = lines[index + 1];
    if (!header.startsWith("|") || !/^\|[\s:|-]+\|$/.test(separator)) continue;
    const cells = header
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim().toLowerCase());
    // The quick-reference inventory is keyed either by name ("Agent | ...")
    // or by number ("# | Skill | ..."), never by an unrelated first column.
    const keyed = cells[0] === keyword.toLowerCase() || cells[0] === "#";
    if (!keyed || !cells.includes(keyword.toLowerCase())) continue;
    let rows = 0;
    for (let cursor = index + 2; cursor < lines.length; cursor += 1) {
      if (!lines[cursor].startsWith("|")) break;
      rows += 1;
    }
    return rows;
  }
  return null;
}

const documentedInventories = [
  { page: "docs/agents.md", keyword: "Agent", expected: inventory.agents },
  { page: "docs/commands.md", keyword: "Command", expected: inventory.commands },
  { page: "docs/skills.md", keyword: "Skill", expected: inventory.skills },
];

for (const { page, keyword, expected } of documentedInventories) {
  const rows = countFirstTableRows(read(page), keyword);
  if (rows === null) {
    fail(page, `no table found with "${keyword}" in its header, so the documented inventory cannot be checked`);
  } else if (rows !== expected) {
    fail(page, `documents ${String(rows)} ${keyword.toLowerCase()}s, but ${String(expected)} are installed`);
  }
}

// The tool registry carries the PRD's 36 tools plus seven declared additions.
// Every name is checked against the registry, not only the total.
const toolsPage = read("docs/tools.md");
const registryTools = registryToolNames(read("src/plugin/tool-registry.ts"));
const documentedTools = [...toolsPage.matchAll(/^\|\s*`(hf_[a-z0-9_]+)`/gm)].map((match) => match[1]);
const missingTools = registryTools.filter((name) => !documentedTools.includes(name));
const phantomTools = documentedTools.filter((name) => !registryTools.includes(name));
if (missingTools.length > 0) {
  fail("docs/tools.md", `does not document: ${missingTools.join(", ")}`);
}
if (phantomTools.length > 0) {
  fail("docs/tools.md", `documents tools the registry does not declare: ${phantomTools.join(", ")}`);
}
for (const match of toolsPage.matchAll(/(\d+) entries/g)) {
  if (Number.parseInt(match[1] ?? "", 10) !== registryTools.length) {
    fail("docs/tools.md", `states ${match[1]} entries, but the registry declares ${String(registryTools.length)}`);
  }
}

// The README gate table is the operator-facing list; it must name exactly the
// gates the code evaluates, plus the optional browser gate.
const readmeGates = documentedGateIds(read("README.md"));
const codeGates = gateIdsFromSource(read("src/core/schemas/index.ts"));
const browserGate = "browserE2ePasses";
const missingGates = codeGates.filter((id) => !readmeGates.includes(id));
const phantomGates = readmeGates.filter((id) => !codeGates.includes(id) && id !== browserGate);
if (missingGates.length > 0) {
  fail("README.md", `does not document the gates: ${missingGates.join(", ")}`);
}
if (phantomGates.length > 0) {
  fail("README.md", `documents gates the code does not evaluate: ${phantomGates.join(", ")}`);
}
// The tree descriptor beside quality-gates.json must state the number of gate
// entries the installer seeds, and the verify section must name the optional
// browser gate it adds.
const documentedSeeded = documentedSeededGateCount(read("docs/commands.md"));
const expectedSeeded = seededGateCount(codeGates);
if (documentedSeeded !== expectedSeeded) {
  fail("docs/commands.md", `states ${documentedSeeded === null ? "no" : String(documentedSeeded)} seeded gates, but the installer seeds ${String(expectedSeeded)}`);
}
if (!read("docs/commands.md").includes("optional browser")) {
  fail("docs/commands.md", "does not name the optional browser gate in the verification section");
}

// Every CLI command and flag named in operator documentation must be accepted
// by the parser. Slash-command flags (`--approve`, `--confirm`) are excluded
// because they belong to /hf-* commands, not the package CLI.
const parserSource = read("src/cli/parse.ts");
const cliCommands = cliCommandsFromSource(parserSource);
const { flags: cliFlags, values: cliValues } = cliFlagsFromSource(parserSource);
const cliDocs = ["README.md", "docs/commands.md", "docs/troubleshooting.md", "docs/migrations.md", "docs/plugins.md"];
for (const page of cliDocs) {
  for (const entry of documentedCliFlags(read(page))) {
    if (!cliCommands.includes(entry.command)) {
      fail(page, `documents unknown command "${entry.command}"`);
    }
    if (!cliFlags.includes(entry.flag) && !cliValues.includes(entry.flag)) {
      fail(page, `documents flag --${entry.flag}, which the parser does not accept`);
    }
  }
}
for (const addition of ["hf_begin_task", "hf_record_attempt", "hf_complete_task", "hf_request_approval", "hf_verify_project", "hf_security_audit", "hf_write_bdd"]) {
  if (!toolsPage.includes(addition)) {
    fail("docs/tools.md", `does not declare the registry addition "${addition}"`);
  }
}

// The gate table: 16 PRD gates plus the optional browser gate, of which 14 are
// required by default. The README table is the reference.
const readme = read("README.md");
const readmeLines = readme.split("\n");
let gateHeaderIndex = -1;
for (let index = 0; index < readmeLines.length - 1; index += 1) {
  const header = readmeLines[index];
  if (!header.startsWith("|")) continue;
  const cells = header
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim().toLowerCase());
  if (cells.includes("gate") && cells.includes("required")) {
    gateHeaderIndex = index;
    break;
  }
}
if (gateHeaderIndex === -1) {
  fail("README.md", "no quality-gate table found, so gate required-ness cannot be checked");
} else {
  const requiredColumn = readmeLines[gateHeaderIndex]
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim().toLowerCase())
    .indexOf("required");
  let gateRows = 0;
  let requiredGates = 0;
  for (let cursor = gateHeaderIndex + 2; cursor < readmeLines.length; cursor += 1) {
    if (!readmeLines[cursor].startsWith("|")) break;
    gateRows += 1;
    const cells = readmeLines[cursor]
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim().toLowerCase());
    if (cells[requiredColumn] === "yes") requiredGates += 1;
  }
  if (gateRows !== 17) {
    fail("README.md", `documents ${String(gateRows)} gates, expected 16 PRD gates plus the optional browser gate`);
  }
  if (requiredGates !== 14) {
    fail("README.md", `documents ${String(requiredGates)} required gates, expected 14`);
  }
}

// ---------------------------------------------------------------------------
// 4. Documented extensions are declared in the skills page.
// ---------------------------------------------------------------------------

const skillsPage = read("docs/skills.md");
for (const extension of DOCUMENTED_SKILL_EXTENSIONS) {
  if (!skillsPage.includes(extension)) {
    fail("docs/skills.md", `does not declare the project extension "${extension}"`);
  }
}

// ---------------------------------------------------------------------------
// 4. The retracted completion document stays retracted.
// ---------------------------------------------------------------------------

const retraction = read("docs/history/mvp-v01-retraction.md");
if (!retraction.includes("RETRACTED")) {
  fail("docs/history/mvp-v01-retraction.md", "must remain a retraction record");
}

// ---------------------------------------------------------------------------
// 5. The stub tree stays deleted. It once held a second, never-shipped copy
//    of the inventory; a reappearance would bring the duplicate-tree failure
//    mode back.
// ---------------------------------------------------------------------------

if (existsSync(join(root, "src", "templates"))) {
  fail("src/templates", "the superseded stub tree was deleted and must not return; assets live in src/assets/opencode");
}

// ---------------------------------------------------------------------------
// 6. The schemas page states the version and kinds the code actually writes,
//    and every shipped asset is marked released.
// ---------------------------------------------------------------------------

const schemaSource = read("src/core/schemas/index.ts");
const codeVersion = schemaVersionFromSource(schemaSource);
const documentedVersion = documentedSchemaVersion(read("docs/schemas.md"));
if (codeVersion === null || documentedVersion === null || codeVersion !== documentedVersion) {
  fail(
    "docs/schemas.md",
    `documents state version ${String(documentedVersion)}, but CURRENT_SCHEMA_VERSION is ${String(codeVersion)}`
  );
}
const kinds = approvalKindsFromSource(schemaSource);
const missingKinds = missingApprovalKinds(read("docs/schemas.md"), kinds);
if (kinds.length === 0 || missingKinds.length > 0) {
  fail("docs/schemas.md", `does not list every approval kind (missing: ${missingKinds.join(", ") || "all"})`);
}
if (/^status:\s*active\s*$/m.test(read("docs/skills.md"))) {
  fail("docs/skills.md", 'uses "status: active"; shipped assets use "released"');
}
for (const file of [...agents, ...commands, ...skills]) {
  if (/^status:\s*v1\.0-target\s*$/m.test(read(file))) {
    fail(file, "is shipped but still marked v1.0-target");
  }
}

// ---------------------------------------------------------------------------
// 7. The release history describes the tree that ships. A schema version, a
//    tool total, or a future-tense claim that no longer matches is drift.
// ---------------------------------------------------------------------------

const changelogSection = changelogCurrentSection(read("CHANGELOG.md"));
const claimedVersion = claimedSchemaVersion(changelogSection);
if (claimedVersion !== null && claimedVersion !== codeVersion) {
  fail("CHANGELOG.md", `states schema version ${String(claimedVersion)}, but the code writes ${String(codeVersion)}`);
}
const registryCount = registryEntryCount(read("src/plugin/tool-registry.ts"));
const claimedTools = claimedToolCount(changelogSection);
if (claimedTools !== null && claimedTools !== registryCount) {
  fail("CHANGELOG.md", `states ${String(claimedTools)} tools, but the registry declares ${String(registryCount)}`);
}
for (const claim of futureTenseClaims(changelogSection)) {
  fail("CHANGELOG.md", `describes the current tree in the future tense: "${claim}"`);
}

// ---------------------------------------------------------------------------

if (failures.length > 0) {
  console.error(`Documentation check failed with ${String(failures.length)} problem(s):\n`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `Documentation check passed: ${String(documentationPages.length)} pages, ` +
    `${String(inventory.agents)} agents, ${String(inventory.commands)} command bodies, ` +
    `${String(inventory.skills)} skills.`,
);
