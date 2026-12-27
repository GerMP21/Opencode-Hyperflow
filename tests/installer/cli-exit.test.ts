import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const originalArgv = process.argv;
const originalExitCode = process.exitCode;
let target: string;

beforeEach(async () => {
  target = await mkdtemp(join(tmpdir(), "hyperflow-cli-exit-"));
  vi.resetModules();
  process.exitCode = undefined;
});

afterEach(async () => {
  process.argv = originalArgv;
  process.exitCode = originalExitCode;
  vi.restoreAllMocks();
  await rm(target, { recursive: true, force: true });
});

/**
 * process.exit() drops pipe output that has not been flushed yet, which cut
 * JSON at 8192 bytes on macOS. The CLI must set the exit code and return.
 */
describe("CLI exit", () => {
  it.each([
    { name: "help", args: ["--help"], code: 0 },
    { name: "an unknown option", args: ["status", "--no-such-option"], code: 2 },
    { name: "a failing doctor", args: ["doctor", "--json"], code: 1 }
  ])("sets the exit code without forcing the process to exit for $name", async ({ args, code }) => {
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    // Always pass a temporary target: if a mocked exit ever falls through, the
    // default command is install, and it must not run against this repository.
    process.argv = ["node", "cli.js", ...args, "--target", target];

    await import("../../src/cli.js");

    await vi.waitFor(() => expect(exit.mock.calls.length > 0 || process.exitCode !== undefined).toBe(true), { timeout: 10_000 });
    expect(exit).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(code);
  });
});
