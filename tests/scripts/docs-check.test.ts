import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  approvalKindsFromSource,
  changelogCurrentSection,
  claimedSchemaVersion,
  claimedToolCount,
  cliCommandsFromSource,
  cliFlagsFromSource,
  documentedCliFlags,
  documentedGateIds,
  documentedSeededGateCount,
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
} from "../../scripts/docs-check-lib.mjs";

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("documentation truth helpers", () => {
  it("detects a planted stale marker and leaves clean prose alone", () => {
    expect(findStaleMarkers("**Not yet shipped.** Target behaviour.")).not.toEqual([]);
    expect(findStaleMarkers("The package ships the v1.0 feature set.")).toEqual([]);
  });

  it("detects a planted broken relative link", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow-docs-link-"));
    roots.push(root);
    await mkdir(join(root, "docs"), { recursive: true });
    await writeFile(join(root, "docs", "page.md"), "", "utf8");

    expect(findBrokenLinks(root, "docs/page.md", "[missing](./other.md)")).toEqual([
      { page: "docs/page.md", target: "./other.md" }
    ]);
    expect(findBrokenLinks(root, "docs/page.md", "[external](https://example.com/x.md) [anchor](#section)")).toEqual([]);

    await writeFile(join(root, "docs", "other.md"), "", "utf8");
    expect(findBrokenLinks(root, "docs/page.md", "[present](./other.md)")).toEqual([]);
  });

  it("compares the documented schema version with the code constant", () => {
    const source = "export const CURRENT_SCHEMA_VERSION = 1;";
    expect(schemaVersionFromSource(source)).toBe(1);
    expect(documentedSchemaVersion("**Schema version 2** is the version.")).toBe(2);
    expect(schemaVersionFromSource("no constant")).toBeNull();
    expect(documentedSchemaVersion("no version")).toBeNull();
  });

  it("finds an approval kind missing from the schema page", () => {
    const source = 'export const ApprovalKindSchema = z.enum(["specs", "plan", "replan"]);';
    const kinds = approvalKindsFromSource(source);
    expect(kinds).toEqual(["specs", "plan", "replan"]);
    expect(missingApprovalKinds("`specs` `plan`", kinds)).toEqual(["replan"]);
    expect(missingApprovalKinds("`specs` `plan` `replan`", kinds)).toEqual([]);
  });

  it("extracts the current changelog section and its claims", () => {
    const markdown = [
      "# Changelog",
      "## [Unreleased] — 1.0.0",
      "The tree carries 43 tools at state schema v1.",
      "## [0.1.0] — 2026-05-21",
      "The older line carried 36 tools at state schema v2."
    ].join("\n");

    const section = changelogCurrentSection(markdown);
    expect(section).toContain("43 tools");
    expect(section).not.toContain("36 tools");
    expect(claimedSchemaVersion(section)).toBe(1);
    expect(claimedToolCount(section)).toBe(43);
    expect(futureTenseClaims(section)).toEqual([]);
  });

  it("detects a future-tense claim and a planted tool count", () => {
    expect(futureTenseClaims("The v1.0 release will contain 36 tools.")).toEqual(["will contain"]);
    expect(claimedToolCount("The 36 tools are registry entries.")).toBe(36);
    expect(registryEntryCount('entry("a", "", z.object({}), run);\nentry("b", "", z.object({}), run);')).toBe(2);
  });

  it("reads the registry names, gate ids, and CLI surface from source", () => {
    const registry = 'entry("hf_one", "One", z.object({}), run);\nentry("hf_two", "Two", z.object({}), run);';
    expect(registryToolNames(registry)).toEqual(["hf_one", "hf_two"]);

    const gates = 'export const gateIds = [\n  "stackKnown",\n  "unitTestsPass"\n] as const;';
    expect(gateIdsFromSource(gates)).toEqual(["stackKnown", "unitTestsPass"]);

    const parser = [
      'export const COMMANDS = ["install", "status", "metrics"] as const;',
      'const FLAG_OPTIONS = new Set(["json", "metrics", "help"]);',
      'const VALUE_OPTIONS = new Set(["target", "reason"]);'
    ].join("\n");
    expect(cliCommandsFromSource(parser)).toEqual(["install", "status", "metrics"]);
    expect(cliFlagsFromSource(parser)).toEqual({ flags: ["json", "metrics", "help"], values: ["target", "reason"] });
  });

  it("finds the README gate table and documented CLI flags", () => {
    const markdown = [
      "## Quality gates",
      "|---|---|---|",
      "| `stackKnown` | yes | — |",
      "| `browserE2ePasses` (browser, optional) | no | — |",
      "",
      "## Safety model",
      "| `notAGate` | yes | — |"
    ].join("\n");
    expect(documentedGateIds(markdown)).toEqual(["stackKnown", "browserE2ePasses"]);

    const docs = "Run `npx opencode-hyperflow status --metrics` or `opencode-hyperflow install --dry-run`.";
    expect(documentedCliFlags(docs)).toEqual([
      { command: "status", flag: "metrics" },
      { command: "install", flag: "dry-run" }
    ]);
  });

  it("reads the seeded gate count from the tree descriptor", () => {
    const markdown = ".hyperflow/\n├── quality-gates.json      # 17 gates (16 plus the optional browser), required flags, thresholds\n";
    expect(documentedSeededGateCount(markdown)).toBe(17);
    expect(documentedSeededGateCount("no descriptor here")).toBeNull();
    expect(seededGateCount(new Array(16).fill("gate"))).toBe(17);
  });
});
