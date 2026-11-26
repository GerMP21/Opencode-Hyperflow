import { describe, expect, it } from "vitest";

import { normalizeTag, tagMatchesVersion } from "../../scripts/release-tag-check.mjs";

describe("release tag check", () => {
  it("normalizes the ref forms a workflow receives", () => {
    expect(normalizeTag("refs/tags/v1.2.3")).toBe("1.2.3");
    expect(normalizeTag("v1.2.3")).toBe("1.2.3");
    expect(normalizeTag("1.2.3")).toBe("1.2.3");
  });

  it("accepts a tag that names the manifest version, including a prerelease", () => {
    expect(tagMatchesVersion("v1.2.3", "1.2.3")).toBe(true);
    expect(tagMatchesVersion("refs/tags/v1.2.3", "1.2.3")).toBe(true);
    expect(tagMatchesVersion("v1.0.0-rc", "1.0.0-rc")).toBe(true);
    expect(tagMatchesVersion("refs/tags/v1.0.0-rc.1", "1.0.0-rc.1")).toBe(true);
  });

  it("refuses a mismatched or malformed tag", () => {
    expect(tagMatchesVersion("v1.2.4", "1.2.3")).toBe(false);
    expect(tagMatchesVersion("v1.2", "1.2.0")).toBe(false);
    expect(tagMatchesVersion("release-1.2.3", "1.2.3")).toBe(false);
    expect(tagMatchesVersion("v1.2.3-rc.1", "1.2.3")).toBe(false);
  });
});
