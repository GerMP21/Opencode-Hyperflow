import { describe, expect, it } from "vitest";

import { npmInvocation } from "../../scripts/npm-invocation.mjs";

describe("npm invocation", () => {
  it("re-enters npm through the running Node when npm_execpath is set", () => {
    const invocation = npmInvocation(["pack", "--json"], {
      env: { npm_execpath: "/usr/lib/node_modules/npm/bin/npm-cli.js" },
      platform: "win32"
    });

    expect(invocation.command).toBe(process.execPath);
    expect(invocation.args).toEqual(["/usr/lib/node_modules/npm/bin/npm-cli.js", "pack", "--json"]);
    expect(invocation.shell).toBe(false);
  });

  it("falls back to the npm binary with a shell only on Windows", () => {
    const windows = npmInvocation(["audit"], { env: {}, platform: "win32" });
    expect(windows.command).toBe("npm");
    expect(windows.args).toEqual(["audit"]);
    expect(windows.shell).toBe(true);

    const linux = npmInvocation(["audit"], { env: {}, platform: "linux" });
    expect(linux.command).toBe("npm");
    expect(linux.shell).toBe(false);
  });

  it("never returns a bare npm when npm_execpath names the npm CLI", () => {
    for (const platform of ["win32", "linux", "darwin"] as const) {
      const invocation = npmInvocation(["run", "build"], { env: { npm_execpath: "/npm/bin/npm-cli.js" }, platform });
      expect(invocation.command, platform).toBe(process.execPath);
    }
  });

  it("does not pass npm arguments to another package manager", () => {
    for (const npmExecpath of ["/usr/bin/pnpm.cjs", "/usr/bin/yarn.js"]) {
      const linux = npmInvocation(["pack", "--json"], { env: { npm_execpath: npmExecpath }, platform: "linux" });
      expect(linux.command, npmExecpath).toBe("npm");
      expect(linux.shell, npmExecpath).toBe(false);

      const windows = npmInvocation(["pack", "--json"], { env: { npm_execpath: npmExecpath }, platform: "win32" });
      expect(windows.command, npmExecpath).toBe("npm");
      expect(windows.shell, npmExecpath).toBe(true);
    }
  });
});
