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
    expect(ci).toContain("timeout-minutes: 30");
    expect(ci).toContain("npm run release:check");
    expect(ci).toContain("permissions:");
    expect(ci).toContain("contents: read");
  });

  it("keeps the OIDC token and the audit requirement in the publish job", async () => {
    const release = await workflow("release.yml");
    const header = release.slice(0, release.indexOf("jobs:"));
    expect(header).toContain("contents: read");
    expect(header).not.toContain("id-token");

    const publishIndex = release.indexOf("  publish:");
    expect(publishIndex).toBeGreaterThan(-1);
    const publish = release.slice(publishIndex);

    expect(publish).toContain("needs: verify");
    expect(publish).toContain("release-tag-check.mjs");
    expect(publish).toContain("id-token: write");
    expect(publish).toContain("HYPERFLOW_REQUIRE_AUDIT");
    expect(publish).toContain("npm publish --provenance");
    expect(publish).toContain("--ignore-scripts");
    expect(publish).toContain("--tag");
    expect(publish).toContain("next");
    expect(publish).not.toContain("npm run verify");
    expect(publish).toContain("timeout-minutes: 30");
  });
});
