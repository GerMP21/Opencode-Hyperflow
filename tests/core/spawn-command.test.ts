import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { commandInvocation } from "../../src/core/spawn-command.js";

const env = { Path: "relative;C:\\tools;C:\\Program Files\\nodejs", PATHEXT: ".COM;.EXE;.BAT;.CMD", ComSpec: "C:\\Windows\\System32\\cmd.exe" };

function windows(executable: string, args: string[], files: string[]) {
  return commandInvocation(executable, args, { cwd: "C:\\project", env, platform: "win32", isFile: (path) => files.includes(path) });
}

describe("commandInvocation", () => {
  it("leaves commands untouched outside Windows", () => {
    expect(commandInvocation("npm", ["test", "a&b"], { cwd: "/project", platform: "linux" })).toEqual({ command: "npm", args: ["test", "a&b"], windowsVerbatimArguments: false });
  });

  it("starts a Windows executable directly", () => {
    expect(windows("node", ["a&b"], ["C:\\tools\\node.exe"])).toEqual({ command: "C:\\tools\\node.exe", args: ["a&b"], windowsVerbatimArguments: false });
  });

  it("runs a .cmd shim through cmd.exe with an escaped path and arguments", () => {
    const invocation = windows("npm", ["test"], ["C:\\Program Files\\nodejs\\npm.cmd"]);

    expect(invocation.command).toBe("C:\\Windows\\System32\\cmd.exe");
    expect(invocation.args).toEqual(["/d", "/s", "/c", '"C:\\Program^ Files\\nodejs\\npm.cmd ^^^"test^^^""']);
    expect(invocation.windowsVerbatimArguments).toBe(true);
  });

  it("does not resolve a bare name from the project or a relative PATH entry", () => {
    expect(windows("npm", ["test"], ["C:\\project\\npm.cmd", "C:\\project\\relative\\npm.cmd"]).command).toBe("npm");
  });

  it("resolves an explicit relative path from the project", () => {
    expect(windows(".\\tools\\check", [], ["C:\\project\\tools\\check.exe"]).command).toBe("C:\\project\\tools\\check.exe");
  });

  it("refuses a batch argument that contains a line break", () => {
    expect(() => windows("npm", ["test\r\ncalc"], ["C:\\tools\\npm.cmd"])).toThrow("line break");
  });

  it.runIf(process.platform === "win32")("passes hostile arguments through a real shim unchanged", async () => {
    const root = await mkdtemp(join(tmpdir(), "hyperflow spawn-"));
    try {
      await writeFile(join(root, "print.cjs"), "process.stdout.write(JSON.stringify(process.argv.slice(2)));\n", "utf8");
      await writeFile(join(root, "shim.cmd"), `@"${process.execPath}" "%~dp0print.cjs" %*\r\n`, "utf8");
      const args = ["plain", "two words", "a&echo injected", "x|y", "%PATH%", "^caret", "<in>", 'say "hi" & more', "trailing\\", "(x)", "!bang!"];
      const invocation = commandInvocation(".\\shim.cmd", args, { cwd: root });

      const stdout = await new Promise<string>((resolveOutput, reject) => {
        const child = spawn(invocation.command, invocation.args, { cwd: root, shell: false, windowsVerbatimArguments: invocation.windowsVerbatimArguments });
        let output = "";
        child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
        child.on("error", reject);
        child.on("close", () => resolveOutput(output));
      });

      expect(JSON.parse(stdout)).toEqual(args);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
