import { describe, expect, it } from "vitest";

import { buildToolRegistry } from "../../src/plugin/tool-registry.js";

describe("hf_validate_specs", () => {
  it("exposes the implementation result shape using ok and specCount", async () => {
    const registry = buildToolRegistry();
    const tool = registry.find((candidate) => candidate.name === "hf_validate_specs");

    expect(tool, "hf_validate_specs is registered").toBeDefined();
    expect(tool?.args.safeParse({}).success, "the arguments are optional").toBe(true);

    // The tool returns the implementation result unchanged, so the caller sees
    // `ok` and `specCount` — not a re-shaped object with invented fields.
    const result = (await tool?.run({} as never, { root: process.cwd(), signal: new AbortController().signal })) as {
      ok: boolean;
      specCount: number;
    };

    expect(result).toHaveProperty("ok");
    expect(result).toHaveProperty("specCount");
    expect(result).not.toHaveProperty("valid");
    expect(result).not.toHaveProperty("specs");
  });
});
