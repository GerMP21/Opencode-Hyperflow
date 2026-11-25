import { describe, expect, it, vi } from "vitest";

import { HyperFlowPlugin } from "../../src/plugin/define.js";

describe("plugin lifecycle", () => {
  it("disposes registrations made before a setup failure", async () => {
    const dispose = vi.fn(async () => undefined);
    let toolsRegistered = false;
    const context = {
      location: { directory: process.cwd() },
      tool: {
        transform: async () => {
          toolsRegistered = true;
          return { dispose };
        },
        hook: async () => ({ dispose: async () => undefined })
      },
      command: {
        transform: async () => {
          throw new Error("command registration failed");
        }
      },
      skill: { transform: async () => ({ dispose: async () => undefined }) },
      session: {
        create: vi.fn(),
        prompt: vi.fn(),
        wait: vi.fn(),
        switchAgent: vi.fn(),
        hook: async () => ({ dispose: async () => undefined })
      },
      permission: { list: async () => [] }
    };

    await expect(HyperFlowPlugin.setup(context as never)).rejects.toThrow("command registration failed");

    expect(toolsRegistered).toBe(true);
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
