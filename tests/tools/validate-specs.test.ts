import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

describe("hf_validate_specs wrapper", () => {
  it("maps the implementation result shape using ok and specCount", async () => {
    const content = await readFile(join(process.cwd(), "src/assets/opencode/tools/hf_validate_specs.ts"), "utf8");

    expect(content).toContain("success: result.ok");
    expect(content).toContain("valid: result.ok");
    expect(content).toContain("specCount: result.specCount");
    expect(content).not.toContain("result.valid");
    expect(content).not.toContain("result.specs.length");
  });
});
