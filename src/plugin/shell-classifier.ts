import type { PermissionOperation } from "../core/permissions.js";

/**
 * Shell-command classification for the permission wall.
 *
 * Classification is by the parsed operation — the executable and its first
 * subcommand — not by a keyword anywhere in the string. That makes
 * `rg deploy docs/` a read and `docker compose up -d` a deploy, and it lets a
 * composed command be judged by its most dangerous segment.
 *
 * The parser is deliberately small. It handles the forms a model actually
 * writes: quoted arguments, `&&`/`||`/`;`/pipes, `sh -c "...">`, command
 * substitution, and the common wrappers (`sudo`, `env`, `timeout`). Anything it
 * cannot parse stays `shell`, which is not a deploy path.
 */

export interface ClassifiedCommand {
  readonly operation: PermissionOperation;
  readonly executable: string | null;
  readonly subcommand: string | null;
}

const READ_EXECUTABLES = new Set([
  "cat", "head", "tail", "less", "more", "wc", "stat", "ls", "pwd", "echo", "printf",
  "rg", "grep", "egrep", "fgrep", "ag", "ack", "awk", "cut", "sort", "uniq", "tr",
  "which", "type", "whereis", "file", "du", "df", "tree", "jq", "yq", "basename", "dirname",
  "test", "true", "false"
]);

const DELETE_EXECUTABLES = new Set(["rm", "rmdir", "del", "unlink", "shred"]);
const SHELL_WRAPPERS = new Set(["sudo", "doas", "command", "time", "nohup", "exec", "builtin"]);

const GIT_READ_SUBCOMMANDS = new Set([
  "status", "log", "diff", "show", "branch", "rev-parse", "remote", "describe", "blame",
  "ls-files", "ls-tree", "cat-file", "grep", "shortlog", "whatchanged", "fetch"
]);

const HELM_READ_SUBCOMMANDS = new Set(["list", "ls", "get", "status", "history", "template", "show", "search"]);
const KUBECTL_READ_SUBCOMMANDS = new Set(["get", "describe", "logs", "top", "explain", "version", "api-resources", "api-versions"]);
const TERRAFORM_READ_SUBCOMMANDS = new Set(["plan", "validate", "fmt", "show", "output", "state"]);
const PULUMI_READ_SUBCOMMANDS = new Set(["preview", "stack", "config", "whoami", "version"]);

const SEVERITY: Record<PermissionOperation, number> = {
  deploy: 10,
  "dependency-install": 6,
  migration: 6,
  "delete-files": 6,
  commit: 6,
  "edit-app-code": 4,
  "edit-hyperflow": 4,
  shell: 3,
  read: 1
};

/** Splits on top-level `&&`, `||`, `;`, newlines, and pipes, respecting quotes. */
export function splitShellSegments(command: string): string[] {
  const segments: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  for (let index = 0; index < command.length; index += 1) {
    const character = command[index] ?? "";
    if (quote !== null) {
      current += character;
      if (character === quote) quote = null;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      current += character;
      continue;
    }
    if (character === "\\") {
      current += character + (command[index + 1] ?? "");
      index += 1;
      continue;
    }
    const pair = command.slice(index, index + 2);
    if (pair === "&&" || pair === "||") {
      segments.push(current);
      current = "";
      index += 1;
      continue;
    }
    if (character === ";" || character === "\n" || character === "|") {
      segments.push(current);
      current = "";
      continue;
    }
    current += character;
  }
  if (current.trim() !== "") segments.push(current);
  return segments.map((segment) => segment.trim()).filter((segment) => segment !== "");
}

/** Quote-aware tokenizer for one command segment. */
export function tokenizeCommand(segment: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let started = false;
  for (let index = 0; index < segment.length; index += 1) {
    const character = segment[index] ?? "";
    if (quote !== null) {
      if (character === quote) {
        quote = null;
      } else if (character === "\\" && quote === '"') {
        current += segment[index + 1] ?? "";
        index += 1;
      } else {
        current += character;
      }
      started = true;
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      started = true;
      continue;
    }
    if (character === "\\") {
      current += segment[index + 1] ?? "";
      index += 1;
      started = true;
      continue;
    }
    if (/\s/.test(character)) {
      if (started) {
        tokens.push(current);
        current = "";
        started = false;
      }
      continue;
    }
    current += character;
    started = true;
  }
  if (started) tokens.push(current);
  return tokens;
}

/**
 * Classifies a shell command by its parsed operation. The result is the most
 * severe operation found across composed segments and command substitutions.
 */
export function classifyCommand(command: string): ClassifiedCommand {
  const classified = classifyRaw(command, 0);
  return classified;
}

function classifyRaw(command: string, depth: number): ClassifiedCommand {
  if (depth > 3) return { operation: "shell", executable: null, subcommand: null };

  let selected: ClassifiedCommand = { operation: "read", executable: null, subcommand: null };
  const consider = (candidate: ClassifiedCommand): void => {
    if (SEVERITY[candidate.operation] > SEVERITY[selected.operation]) selected = candidate;
  };

  for (const segment of splitShellSegments(command)) {
    consider(classifySegment(segment, depth));
  }

  // Command substitution can hide a deploy from the outer tokenizer.
  for (const match of command.matchAll(/\$\(([^()]*)\)/g)) {
    if (match[1] !== undefined) consider(classifyRaw(match[1], depth + 1));
  }
  for (const match of command.matchAll(/`([^`]*)`/g)) {
    if (match[1] !== undefined) consider(classifyRaw(match[1], depth + 1));
  }

  return selected;
}

function classifySegment(segment: string, depth: number): ClassifiedCommand {
  let argv = tokenizeCommand(segment);
  argv = stripWrappers(argv);
  const executable = argv[0] ?? null;
  if (executable === null) return { operation: "read", executable: null, subcommand: null };
  const name = executable.split("/").pop() ?? executable;

  // A nested shell string is classified recursively.
  const shellFlag = argv.findIndex((token, index) => index > 0 && /^-[a-z]*c[a-z]*$/i.test(token));
  if (["sh", "bash", "zsh", "dash", "ksh"].includes(name) && shellFlag !== -1) {
    const inner = argv[shellFlag + 1];
    if (inner !== undefined) return classifyRaw(inner, depth + 1);
  }

  if (name === "git") return classifyGit(argv);

  if (name === "docker" || name === "docker-compose") return classifyDocker(argv);
  if (name === "helm") return classifySubcommand(argv, 1, HELM_READ_SUBCOMMANDS, new Set(["upgrade", "install", "uninstall", "rollback"]));
  if (name === "kubectl") return classifySubcommand(argv, 1, KUBECTL_READ_SUBCOMMANDS, new Set(["apply", "create", "delete", "rollout", "replace", "patch", "edit"]));
  if (name === "terraform") return classifySubcommand(argv, 1, TERRAFORM_READ_SUBCOMMANDS, new Set(["apply", "destroy", "import"]));
  if (name === "pulumi") return classifySubcommand(argv, 1, PULUMI_READ_SUBCOMMANDS, new Set(["up", "destroy"]));
  if (name === "aws") return classifyAws(argv);

  if (["firebase", "vercel", "netlify", "fly", "surge", "wrangler"].includes(name)) {
    const sub = firstPositional(argv, 1);
    if (sub === "deploy" || sub === "publish" || sub === "up") return result("deploy", name, sub);
    return result("shell", name, sub);
  }
  if (name === "gh" && firstPositional(argv, 1) === "release" && firstPositional(argv, 2) === "create") {
    return result("deploy", name, "release");
  }
  if (["npm", "pnpm", "yarn", "bun"].includes(name)) {
    const sub = firstPositional(argv, 1);
    if (sub === "publish") return result("deploy", name, sub);
    if (sub === "install" || sub === "add" || sub === "update" || sub === "upgrade" || sub === "i") {
      return result("dependency-install", name, sub);
    }
    return result("shell", name, sub);
  }
  if (name === "pip" || name === "pip3") {
    const sub = firstPositional(argv, 1);
    return result(sub === "install" ? "dependency-install" : "shell", name, sub);
  }
  if (name === "apt" || name === "apt-get" || name === "brew" || name === "cargo" || name === "go" || name === "composer") {
    const sub = firstPositional(argv, 1);
    if (sub === "install" || sub === "add" || sub === "get" || sub === "require") {
      return result("dependency-install", name, sub);
    }
    return result("shell", name, sub);
  }

  if (name === "prisma" || name === "knex" || name === "sequelize" || name === "alembic" || name === "flyway" || name === "rails") {
    const sub = firstPositional(argv, 1);
    if (sub === "migrate" || sub === "db:migrate" || sub === "upgrade" || sub === "migration") {
      return result("migration", name, sub);
    }
    return result("shell", name, sub);
  }

  if (DELETE_EXECUTABLES.has(name)) return result("delete-files", name, null);
  if (name === "find" && argv.some((token) => token === "-delete")) return result("delete-files", name, "-delete");
  if (name === "sed") {
    const inPlace = argv.slice(1).some((token) => token === "-i" || token.startsWith("-i") || token === "--in-place" || token.startsWith("--in-place="));
    return result(inPlace ? "edit-app-code" : "read", name, null);
  }
  if (READ_EXECUTABLES.has(name)) return result("read", name, null);
  if (name === "find") return result("read", name, null);

  return result("shell", name, firstPositional(argv, 1));
}

function classifyGit(argv: string[]): ClassifiedCommand {
  const sub = gitSubcommand(argv);
  if (sub === null) return result("shell", "git", null);
  if (sub === "commit" || sub === "push" || sub === "tag") return result("commit", "git", sub);
  if (sub === "rm") return result("delete-files", "git", sub);
  if (GIT_READ_SUBCOMMANDS.has(sub)) return result("read", "git", sub);
  return result("shell", "git", sub);
}

/** The subcommand of a git invocation, skipping global options that take a value. */
function gitSubcommand(argv: string[]): string | null {
  const withValue = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"]);
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index] ?? "";
    if (withValue.has(token)) {
      index += 1;
      continue;
    }
    if (token.startsWith("-")) continue;
    return token;
  }
  return null;
}

function classifyDocker(argv: string[]): ClassifiedCommand {
  const name = argv[0]?.split("/").pop() ?? "docker";
  if (name === "docker-compose") {
    const sub = firstPositional(argv, 1);
    if (sub === "up" || sub === "start") return result("deploy", name, sub);
    return result("shell", name, sub);
  }
  const first = firstPositional(argv, 1);
  if (first === "push") return result("deploy", "docker", "push");
  if (first === "compose" || first === "stack") {
    const sub = firstPositional(argv, 2);
    if (sub === "up" || sub === "start") return result("deploy", "docker", `${first} ${sub}`);
    return result("shell", "docker", `${first} ${sub ?? ""}`.trim());
  }
  return result("shell", "docker", first);
}

function classifySubcommand(
  argv: string[],
  index: number,
  readSubcommands: ReadonlySet<string>,
  deploySubcommands: ReadonlySet<string>
): ClassifiedCommand {
  const name = argv[0]?.split("/").pop() ?? "unknown";
  const sub = firstPositional(argv, index);
  if (sub !== null && deploySubcommands.has(sub)) return result("deploy", name, sub);
  if (sub !== null && readSubcommands.has(sub)) return result("read", name, sub);
  return result("shell", name, sub);
}

function classifyAws(argv: string[]): ClassifiedCommand {
  const first = firstPositional(argv, 1);
  const second = firstPositional(argv, 2);
  if (first === "s3" && (second === "sync" || second === "cp" || second === "mv")) {
    return result("deploy", "aws", `s3 ${second}`);
  }
  return result("shell", "aws", first);
}

function firstPositional(argv: string[], start: number): string | null {
  for (let index = start; index < argv.length; index += 1) {
    const token = argv[index] ?? "";
    if (!token.startsWith("-")) return token;
  }
  return null;
}

/** Drops env assignments and the wrappers that only launch another command. */
function stripWrappers(input: string[]): string[] {
  const argv = [...input];
  let changed = true;
  while (changed && argv.length > 0) {
    changed = false;
    const name = (argv[0] ?? "").split("/").pop() ?? "";
    if (name === "env" || name === "time") {
      argv.shift();
      while (argv.length > 0 && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0] ?? "") || (argv[0] ?? "").startsWith("-"))) {
        argv.shift();
      }
      changed = true;
      continue;
    }
    if (name === "timeout") {
      argv.shift();
      if (argv.length > 0 && !(argv[0] ?? "").startsWith("-")) argv.shift();
      while (argv.length > 0 && (argv[0] ?? "").startsWith("-")) argv.shift();
      changed = true;
      continue;
    }
    if (SHELL_WRAPPERS.has(name)) {
      argv.shift();
      while (argv.length > 0 && (argv[0] ?? "").startsWith("-")) {
        const flag = argv[0] ?? "";
        argv.shift();
        if (["-u", "-g", "-p", "-n"].includes(flag) && argv.length > 0) argv.shift();
      }
      changed = true;
      continue;
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0] ?? "")) {
      argv.shift();
      changed = true;
    }
  }
  return argv;
}

function result(operation: PermissionOperation, executable: string, subcommand: string | null): ClassifiedCommand {
  return { operation, executable, subcommand };
}

/** True when a command resolves to a deployment operation. */
export function isDeployCommand(command: string): boolean {
  return classifyCommand(command).operation === "deploy";
}
