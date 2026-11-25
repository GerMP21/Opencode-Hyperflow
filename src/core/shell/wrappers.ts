/**
 * Launcher stripping.
 *
 * Models wrap real commands in `sudo`, `env`, `timeout`, `xargs`, `npx`, and
 * friends. Classification must see the command that actually runs, not the
 * launcher. Each wrapper consumes its own options (and the values of options
 * that take one) before the wrapped executable is examined.
 */

const ENV_VALUE_FLAGS = ["-u", "--unset", "-C", "--chdir"];
const TIME_VALUE_FLAGS = ["-f", "--format", "-o", "--output"];
const TIMEOUT_VALUE_FLAGS = ["-s", "--signal", "-k", "--kill-after"];
const XARGS_VALUE_FLAGS = ["-I", "--replace", "-n", "--max-args", "-P", "--max-procs", "-L", "--max-lines", "-s", "--max-chars", "-d", "--delimiter", "-E", "-e", "--eof", "-a", "--arg-file"];
const NPX_VALUE_FLAGS = ["-p", "--package", "-c", "--call", "--prefix"];
const SUDO_VALUE_FLAGS = ["-u", "--user", "-g", "--group", "-p", "--prompt", "-C", "--close-from", "-h", "--host", "-U", "--other-user", "-r", "--role", "-t", "--type", "-D", "--chdir"];
const EXEC_VALUE_FLAGS = ["-a"];

export function isAssignment(token: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*=/.test(token);
}

/** True when the token is one of `flag`, `flag=value`, or an attached short form. */
function matchesValueFlag(token: string, flag: string): boolean {
  if (token === flag) return true;
  if (token.startsWith(`${flag}=`)) return true;
  return flag.startsWith("-") && !flag.startsWith("--") && flag.length === 2 && token.startsWith(flag) && token.length > 2;
}

/** Consumes option tokens (and their values) until the first positional token. */
function skipOptions(argv: string[], valueFlags: readonly string[]): string[] {
  const remaining = [...argv];
  while (remaining.length > 0) {
    const token = remaining[0] ?? "";
    if (isAssignment(token)) {
      remaining.shift();
      continue;
    }
    if (!token.startsWith("-") || token === "-") return remaining;
    const flag = valueFlags.find((candidate) => matchesValueFlag(token, candidate));
    if (flag === undefined) {
      remaining.shift();
      continue;
    }
    if (token === flag) {
      remaining.shift();
      if (remaining.length > 0) remaining.shift();
    } else {
      remaining.shift();
    }
  }
  return remaining;
}

/** The first positional token at or after `start`, skipping option values. */
export function firstPositional(argv: string[], start: number, valueFlags: readonly string[] = []): string | null {
  let index = start;
  while (index < argv.length) {
    const token = argv[index] ?? "";
    if (!token.startsWith("-")) return token;
    const flag = valueFlags.find((candidate) => matchesValueFlag(token, candidate));
    if (flag === undefined) {
      index += 1;
      continue;
    }
    index += token === flag ? 2 : 1;
  }
  return null;
}

/** Drops env assignments and the wrappers that only launch another command. */
export function stripWrappers(input: string[]): string[] {
  let argv = [...input];
  let changed = true;
  while (changed && argv.length > 0) {
    changed = false;
    const name = (argv[0] ?? "").split(/[\\/]/).pop() ?? "";

    if (name === "env") {
      argv = skipOptions(argv.slice(1), ENV_VALUE_FLAGS);
      changed = true;
      continue;
    }
    if (name === "time") {
      argv = skipOptions(argv.slice(1), TIME_VALUE_FLAGS);
      changed = true;
      continue;
    }
    if (name === "timeout") {
      argv = skipOptions(argv.slice(1), TIMEOUT_VALUE_FLAGS);
      // The first positional is the duration; the wrapped command follows it.
      if (argv.length > 0 && !argv[0]?.startsWith("-")) argv = argv.slice(1);
      argv = skipOptions(argv, TIMEOUT_VALUE_FLAGS);
      changed = true;
      continue;
    }
    if (name === "xargs") {
      argv = skipOptions(argv.slice(1), XARGS_VALUE_FLAGS);
      changed = true;
      continue;
    }
    if (name === "npx") {
      argv = skipOptions(argv.slice(1), NPX_VALUE_FLAGS);
      changed = true;
      continue;
    }
    if ((name === "pnpm" || name === "yarn" || name === "bun") && (argv[1] ?? "") === "dlx") {
      argv = skipOptions(argv.slice(2), NPX_VALUE_FLAGS);
      changed = true;
      continue;
    }
    if (name === "sudo" || name === "doas") {
      argv = skipOptions(argv.slice(1), SUDO_VALUE_FLAGS);
      changed = true;
      continue;
    }
    if (name === "exec") {
      argv = skipOptions(argv.slice(1), EXEC_VALUE_FLAGS);
      changed = true;
      continue;
    }
    if (name === "command" || name === "nohup" || name === "builtin") {
      argv = skipOptions(argv.slice(1), []);
      changed = true;
      continue;
    }
    if (isAssignment(argv[0] ?? "")) {
      argv = argv.slice(1);
      changed = true;
      continue;
    }
  }
  return argv;
}
