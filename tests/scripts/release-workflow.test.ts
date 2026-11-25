import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const root = process.cwd();

async function workflow(name: string): Promise<string> {
  return readFile(join(root, ".github", "workflows", name), "utf8");
}

describe("release workflows", () => {
  it("runs the gate on every supported platform and Node line", async () => {
    const ci = await workflow("ci.yml");

    expect(ci).toContain("ubuntu-latest");
    expect(ci).toContain("macos-latest");
    expect(ci).toContain("windows-latest");
    expect(ci).toContain("node: [20, 22]");
    expect(ci).toContain("HYPERFLOW_REQUIRE_AUDIT");
    expect(ci).toContain("npm run release:check");
  });

  it("checks the tag before publishing with provenance", async () => {
    const release = await workflow("release.yml");
    const tagCheck = release.indexOf("release-tag-check.mjs");
    const publishJob = release.indexOf("publish:");

    expect(tagCheck).toBeGreaterThan(-1);
    expect(publishJob).toBeGreaterThan(tagCheck);
    expect(release).toContain("id-token: write");
    expect(release).toContain("npm publish --provenance");
    expect(release).toContain("needs: verify");
  });
});
