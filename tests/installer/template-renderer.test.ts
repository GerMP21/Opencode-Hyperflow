import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { digestManagedContent, withManagedMarker, TEMPLATE_VERSION } from "../../src/installer/template-renderer.js";

const agentsDirectory = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "assets", "opencode", "agents");

describe("managed marker", () => {
  it("adds a version and digest to markdown files", () => {
    const body = "---\nname: example\n---\n\nBody\n";
    const marked = withManagedMarker(body, "agents/example.md");

    expect(marked).toContain(`version=${TEMPLATE_VERSION} hash=`);
    expect(digestManagedContent(marked)).toBe(digestManagedContent(body));
    expect(digestManagedContent(marked)).toBe(digestManagedContent(withManagedMarker(body, "agents/example.md")));
    expect(digestManagedContent(`${marked}extra`)).not.toBe(digestManagedContent(marked));
  });

  it("does not add a digest to json or javascript markers", () => {
    expect(withManagedMarker('{"a":1}', "package.json")).not.toContain("hash=");
    expect(withManagedMarker("export default 1\n", "index.js")).not.toContain("hash=");
  });

  it("keeps every packaged agent source model-free", async () => {
    for (const entry of await readdir(agentsDirectory)) {
      if (!entry.endsWith(".md")) {
        continue;
      }
      const content = await readFile(join(agentsDirectory, entry), "utf8");
      expect(content, entry).not.toMatch(/^model:/m);
    }
  });
});
