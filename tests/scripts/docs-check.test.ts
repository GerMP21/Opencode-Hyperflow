import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  approvalKindsFromSource,
  documentedSchemaVersion,
  findBrokenLinks,
  findStaleMarkers,
  missingApprovalKinds,
  schemaVersionFromSource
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
});
