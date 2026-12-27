import { spawn, type ChildProcess } from "node:child_process";
import { statSync } from "node:fs";
import { win32 } from "node:path";

/**
 * Starts a project command without handing its text to a shell.
 *
 * On Windows `npm`, `npx` and most test runners are `.cmd` shims. Those cannot
 * be started directly, so the shim is resolved from PATH and run through
 * cmd.exe with every argument escaped. Executables are always started directly.
 */

export interface CommandInvocation {
  command: string;
  args: string[];
  windowsVerbatimArguments: boolean;
}

export interface CommandInvocationOptions {
  cwd: string;
  env?: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
  isFile?: (path: string) => boolean;
}

const CMD_META_CHARACTERS = /([()\][%!^"`<>&|;, *?])/g;

export function commandInvocation(executable: string, args: readonly string[], options: CommandInvocationOptions): CommandInvocation {
  const direct = { command: executable, args: [...args], windowsVerbatimArguments: false };
  if ((options.platform ?? process.platform) !== "win32") return direct;

  const env = options.env ?? process.env;
  const resolved = resolveWindowsExecutable(executable, options.cwd, env, options.isFile ?? isRegularFile);
  if (resolved === null) return direct;
  if (!/\.(?:cmd|bat)$/i.test(resolved)) return { ...direct, command: resolved };

  if ([resolved, ...args].some((value) => /[\r\n\0]/.test(value))) {
    throw new Error("Refused to run a Windows batch command whose arguments contain a line break or NUL.");
  }
  const line = [escapeMeta(resolved), ...args.map(escapeBatchArgument)].join(" ");
  return {
    command: environmentValue(env, "ComSpec") ?? "cmd.exe",
    args: ["/d", "/s", "/c", `"${line}"`],
    windowsVerbatimArguments: true
  };
}

/** Ends a command. On Windows the shim's children must be ended too, or they keep the output pipes open. */
export function terminateCommand(child: ChildProcess): void {
  if (process.platform !== "win32" || child.pid === undefined) {
    child.kill("SIGTERM");
    return;
  }
  const killer = spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { shell: false, windowsHide: true, stdio: "ignore" });
  killer.on("error", () => { child.kill("SIGTERM"); });
}

/** Never looks in the working directory for a bare name, so a project file cannot shadow a tool. */
function resolveWindowsExecutable(
  executable: string,
  cwd: string,
  env: Record<string, string | undefined>,
  isFile: (path: string) => boolean
): string | null {
  const extensions = (environmentValue(env, "PATHEXT") ?? ".COM;.EXE;.BAT;.CMD").split(";").filter((extension) => extension !== "");
  const hasExtension = extensions.some((extension) => executable.toLowerCase().endsWith(extension.toLowerCase()));
  const names = hasExtension ? [executable] : extensions.map((extension) => `${executable}${extension.toLowerCase()}`);
  const directories = /[\\/]/.test(executable)
    ? [cwd]
    : (environmentValue(env, "PATH") ?? "").split(";").map((entry) => entry.replace(/^"|"$/g, "")).filter((entry) => win32.isAbsolute(entry));
  for (const directory of directories) {
    for (const name of names) {
      const candidate = win32.resolve(directory, name);
      if (isFile(candidate)) return candidate;
    }
  }
  return null;
}

/** Windows environment names are case-insensitive, but a copied environment object is not. */
function environmentValue(env: Record<string, string | undefined>, name: string): string | undefined {
  const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : env[key];
}

function escapeMeta(value: string): string {
  return value.replace(CMD_META_CHARACTERS, "^$1");
}

/** Escaped twice: cmd.exe parses the line once, and the shim parses it again when it forwards `%*`. */
function escapeBatchArgument(value: string): string {
  const quoted = `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, "$1$1")}"`;
  return escapeMeta(escapeMeta(quoted));
}

function isRegularFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}
