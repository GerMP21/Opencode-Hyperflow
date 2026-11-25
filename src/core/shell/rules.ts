import {
  basenameOf,
  result,
  type ClassifiedCommand,
  type Recurse
} from "./types.js";
import { firstPositional } from "./wrappers.js";

const READ_EXECUTABLES = new Set([
  "cat", "head", "tail", "less", "more", "wc", "stat", "ls", "pwd", "echo", "printf",
  "rg", "grep", "egrep", "fgrep", "ag", "ack", "awk", "cut", "sort", "uniq", "tr",
  "which", "type", "whereis", "file", "du", "df", "tree", "jq", "yq", "basename", "dirname",
  "test", "true", "false"
]);

const DELETE_EXECUTABLES = new Set(["rm", "rmdir", "del", "unlink", "shred"]);

const GIT_READ_SUBCOMMANDS = new Set([
  "status", "log", "diff", "show", "branch", "rev-parse", "remote", "describe", "blame",
  "ls-files", "ls-tree", "cat-file", "grep", "shortlog", "whatchanged", "fetch"
]);

const KUBECTL_READ = new Set(["get", "describe", "logs", "top", "explain", "version", "api-resources", "api-versions", "cluster-info"]);
const KUBECTL_DEPLOY = new Set(["apply", "create", "delete", "rollout", "replace", "patch", "edit", "set", "scale", "annotate", "label", "run", "expose", "autoscale", "cordon", "uncordon", "drain", "taint"]);
const HELM_READ = new Set(["list", "ls", "get", "status", "history", "template", "show", "search", "version", "env"]);
const HELM_DEPLOY = new Set(["upgrade", "install", "uninstall", "rollback"]);
const TERRAFORM_READ = new Set(["plan", "validate", "fmt", "show", "output", "state", "providers", "version", "graph"]);
const TERRAFORM_DEPLOY = new Set(["apply", "destroy", "import", "taint", "untaint"]);
const PULUMI_READ = new Set(["preview", "stack", "config", "whoami", "version", "logs"]);
const PULUMI_DEPLOY = new Set(["up", "destroy", "cancel", "refresh"]);

const DOCKER_COMPOSE_VALUE_FLAGS = ["-f", "--file", "-p", "--project-name", "--profile", "--env-file", "--project-directory", "--ansi", "--progress"];

const PACKAGE_MANAGER_BUILTINS = new Set([
  "install", "i", "add", "remove", "rm", "uninstall", "update", "upgrade", "up", "ci",
  "test", "run", "exec", "x", "dlx", "create", "init", "link", "unlink", "list", "ls",
  "outdated", "audit", "why", "publish", "pack", "version", "cache", "config", "workspace",
  "workspaces", "patch", "prune", "dedupe", "start", "build", "lint", "format", "typecheck"
]);

const INTERPRETERS = new Set(["bash", "sh", "zsh", "dash", "ksh", "node", "deno", "bun", "python", "python3", "ruby", "perl", "php", "tsx", "ts-node", "npx"]);

const DOCKER_READ = new Set(["ps", "images", "inspect", "logs", "version", "info", "stats", "top", "port", "list", "ls"]);
const DOCKER_COMPOSE_READ = new Set(["ps", "config", "logs", "images", "top", "port", "version", "ls", "list"]);
const KUBECTL_VALUE_FLAGS = ["-n", "--namespace", "--context", "--kubeconfig", "-o", "--output", "-f", "--filename", "-l", "--selector", "--cluster", "--user", "-c", "--container"];
const HELM_VALUE_FLAGS = ["-f", "--values", "-n", "--namespace", "--set", "--set-string", "--set-file", "--version", "--repo", "--kube-context", "--kubeconfig", "--username", "--password"];
const TERRAFORM_VALUE_FLAGS = ["-var", "-var-file", "-target", "-chdir", "-lock-timeout", "-parallelism"];
const PULUMI_VALUE_FLAGS = ["-s", "--stack", "--config-file", "-c", "--config"];
const AWS_VALUE_FLAGS = ["--region", "--profile", "--stack-name", "--cluster", "--service", "--function-name", "--query", "--output", "--endpoint-url", "--bucket", "--key"];
const GH_VALUE_FLAGS = ["-R", "--repo", "--hostname"];
const PACKAGE_VALUE_FLAGS = ["--prefix", "--registry", "--workspace", "-w", "--filter", "-F"];
const TASK_RUNNER_VALUE_FLAGS = ["-f", "--file", "-C", "--directory", "-j", "--jobs", "-n", "--justfile", "-d", "--working-directory"];

/** A script target whose basename names a deployment. */
export function isDeployScriptName(path: string): boolean {
  const base = basenameOf(path).replace(/\.(sh|bash|zsh|js|mjs|cjs|ts|py|rb|php|pl)$/i, "").toLowerCase();
  return /^(deploy|deployment|publish)([-_.:].*)?$/.test(base);
}

function isScriptPath(token: string): boolean {
  return /\.(sh|bash|zsh|js|mjs|cjs|ts|py|rb|php|pl)$/i.test(token) || token.startsWith("./") || token.startsWith("../") || token.startsWith("/");
}

/** The first script-like positional at or after `start`, skipping option values. */
function firstScript(argv: string[], start: number, valueFlags: readonly string[] = []): string | null {
  let index = start;
  while (index < argv.length) {
    const token = argv[index] ?? "";
    if (!token.startsWith("-") && isScriptPath(token)) return token;
    const flag = valueFlags.find((candidate) => token === candidate || token.startsWith(`${candidate}=`));
    index += flag === undefined ? 1 : token === flag ? 2 : 1;
  }
  return null;
}

export function classifySegment(depth: number, recurse: Recurse, argv: string[]): ClassifiedCommand {
  const executable = argv[0] ?? null;
  if (executable === null) return result("read", "", null);
  const name = basenameOf(executable);
  const lower = name.toLowerCase();

  // A nested shell string is classified recursively.
  const shellFlag = argv.findIndex((token, index) => index > 0 && /^-[a-z]*c[a-z]*$/i.test(token));
  if (["sh", "bash", "zsh", "dash", "ksh"].includes(lower) && shellFlag !== -1) {
    const inner = argv[shellFlag + 1];
    if (inner !== undefined) return recurse(inner, depth + 1);
  }

  if (lower === "eval") {
    const inner = argv.slice(1).join(" ");
    if (inner.trim() !== "") return recurse(inner, depth + 1);
    return result("shell", name, null);
  }

  if (lower === "source" || lower === ".") {
    const target = firstPositional(argv, 1);
    if (target !== null && isDeployScriptName(target)) return result("deploy", name, target);
    return result("shell", name, target);
  }

  if (lower === "find") {
    if (argv.some((token) => token === "-delete")) return result("delete-files", name, "-delete");
    const execIndex = argv.findIndex((token) => token === "-exec" || token === "-execdir");
    if (execIndex !== -1) {
      const end = argv.findIndex((token, index) => index > execIndex && (token === ";" || token === "+" || token === "\\;"));
      const payload = argv.slice(execIndex + 1, end === -1 ? undefined : end);
      if (payload.length > 0) return recurse(payload.join(" "), depth + 1);
    }
    return result("read", name, null);
  }

  if (lower === "git") return classifyGit(argv);
  if (lower === "docker" || lower === "docker-compose") return classifyDocker(argv);
  if (lower === "kubectl") return classifySubcommand(argv, KUBECTL_VALUE_FLAGS, KUBECTL_READ, KUBECTL_DEPLOY);
  if (lower === "helm") return classifySubcommand(argv, HELM_VALUE_FLAGS, HELM_READ, HELM_DEPLOY);
  if (lower === "terraform") return classifySubcommand(argv, TERRAFORM_VALUE_FLAGS, TERRAFORM_READ, TERRAFORM_DEPLOY);
  if (lower === "pulumi") return classifySubcommand(argv, PULUMI_VALUE_FLAGS, PULUMI_READ, PULUMI_DEPLOY);
  if (lower === "aws") return classifyAws(argv);

  if (["npm", "pnpm", "yarn", "bun"].includes(lower)) return classifyPackageManager(lower, argv);
  if (lower === "pip" || lower === "pip3" || lower === "apt" || lower === "apt-get" || lower === "brew" || lower === "cargo" || lower === "go" || lower === "composer") {
    const sub = firstPositional(argv, 1);
    if (sub === "install" || sub === "add" || sub === "get" || sub === "require") return result("dependency-install", name, sub);
    return result("shell", name, sub);
  }

  if (lower === "prisma" || lower === "knex" || lower === "sequelize" || lower === "alembic" || lower === "flyway" || lower === "rails") {
    const sub = firstPositional(argv, 1);
    if (sub === "migrate" || sub === "db:migrate" || sub === "upgrade" || sub === "migration") return result("migration", name, sub);
    return result("shell", name, sub);
  }

  if (["make", "gmake", "just", "task"].includes(lower)) {
    const target = firstPositional(argv, 1, TASK_RUNNER_VALUE_FLAGS);
    if (target !== null && isDeployScriptName(target)) return result("deploy", name, target);
    return result("shell", name, target);
  }

  if (["firebase", "vercel", "netlify", "fly", "surge", "wrangler", "serverless"].includes(lower)) {
    if (lower === "vercel" && argv.some((token) => token === "--prod")) return result("deploy", name, "--prod");
    const sub = firstPositional(argv, 1);
    if (sub === "deploy" || sub === "publish" || sub === "up") return result("deploy", name, sub);
    return result("shell", name, sub);
  }
  if (lower === "gh") {
    const release = firstPositional(argv, 1, GH_VALUE_FLAGS);
    const releaseIndex = positionalIndex(argv, 1, GH_VALUE_FLAGS);
    const create = releaseIndex === -1 ? null : firstPositional(argv, releaseIndex + 1, GH_VALUE_FLAGS);
    if (release === "release" && create === "create") return result("deploy", name, "release");
    return result("shell", name, release);
  }

  if (INTERPRETERS.has(lower)) {
    const script = firstScript(argv, 1);
    if (script !== null && isDeployScriptName(script)) return result("deploy", name, script);
    return result("shell", name, script ?? firstPositional(argv, 1));
  }

  if (isScriptPath(executable) && isDeployScriptName(executable)) return result("deploy", name, executable);

  if (DELETE_EXECUTABLES.has(lower)) return result("delete-files", name, null);
  if (lower === "sed") {
    const inPlace = argv.slice(1).some((token) => token === "-i" || token.startsWith("-i") || token === "--in-place" || token.startsWith("--in-place="));
    return result(inPlace ? "edit-app-code" : "read", name, null);
  }
  if (READ_EXECUTABLES.has(lower)) return result("read", name, null);
  if (lower === "find") return result("read", name, null);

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
  const name = basenameOf(argv[0] ?? "docker");
  if (name === "docker-compose") {
    const sub = firstPositional(argv, 1, DOCKER_COMPOSE_VALUE_FLAGS);
    if (sub === "up" || sub === "start") return result("deploy", name, sub);
    if (sub !== null && DOCKER_COMPOSE_READ.has(sub)) return result("read", name, sub);
    return result("shell", name, sub);
  }
  const first = firstPositional(argv, 1, DOCKER_COMPOSE_VALUE_FLAGS);
  if (first === "push") return result("deploy", "docker", "push");
  if (first === "compose") {
    const sub = firstPositional(argv, 2, DOCKER_COMPOSE_VALUE_FLAGS);
    if (sub === "up" || sub === "start") return result("deploy", "docker", `compose ${sub}`);
    if (sub !== null && DOCKER_COMPOSE_READ.has(sub)) return result("read", "docker", `compose ${sub}`);
    return result("shell", "docker", `compose ${sub ?? ""}`.trim());
  }
  if (first === "stack") {
    const sub = firstPositional(argv, 2);
    if (sub === "deploy") return result("deploy", "docker", "stack deploy");
    return result("shell", "docker", `stack ${sub ?? ""}`.trim());
  }
  if (first === "service") {
    const sub = firstPositional(argv, 2);
    if (sub === "create" || sub === "update" || sub === "rollback") return result("deploy", "docker", `service ${sub}`);
    return result("shell", "docker", `service ${sub ?? ""}`.trim());
  }
  if (first !== null && DOCKER_READ.has(first)) return result("read", "docker", first);
  return result("shell", "docker", first);
}

function classifySubcommand(
  argv: string[],
  valueFlags: readonly string[],
  readSubcommands: ReadonlySet<string>,
  deploySubcommands: ReadonlySet<string>
): ClassifiedCommand {
  const name = basenameOf(argv[0] ?? "unknown");
  const sub = firstPositional(argv, 1, valueFlags);
  if (sub !== null && deploySubcommands.has(sub)) return result("deploy", name, sub);
  if (sub !== null && readSubcommands.has(sub)) return result("read", name, sub);
  return result("shell", name, sub);
}

function classifyAws(argv: string[]): ClassifiedCommand {
  const serviceIndex = positionalIndex(argv, 1, AWS_VALUE_FLAGS);
  const service = serviceIndex === -1 ? null : (argv[serviceIndex] ?? null);
  const operationIndex = serviceIndex === -1 ? -1 : positionalIndex(argv, serviceIndex + 1, AWS_VALUE_FLAGS);
  const operation = operationIndex === -1 ? null : (argv[operationIndex] ?? null);
  if (service === "s3" && (operation === "sync" || operation === "cp" || operation === "mv")) {
    return result("deploy", "aws", `s3 ${operation}`);
  }
  if (service === "cloudformation" && (operation === "deploy" || operation === "create-stack" || operation === "update-stack" || operation === "delete-stack")) {
    return result("deploy", "aws", `cloudformation ${operation}`);
  }
  if (service === "ecs" && (operation === "update-service" || operation === "create-service")) {
    return result("deploy", "aws", `ecs ${operation}`);
  }
  if (service === "lambda" && (operation === "update-function-code" || operation === "publish-version")) {
    return result("deploy", "aws", `lambda ${operation}`);
  }
  if (service === "deploy" && operation === "create-deployment") {
    return result("deploy", "aws", "deploy create-deployment");
  }
  if (service === "elasticbeanstalk" && (operation === "create-environment" || operation === "update-environment")) {
    return result("deploy", "aws", `elasticbeanstalk ${operation}`);
  }
  return result("shell", "aws", service);
}

function classifyPackageManager(name: string, argv: string[]): ClassifiedCommand {
  const sub = firstPositional(argv, 1, PACKAGE_VALUE_FLAGS);

  // `pnpm deploy` is a package-manager deployment command, not a script.
  if (name === "pnpm" && sub === "deploy") return result("deploy", name, sub);

  if (sub === "publish") return result("deploy", name, sub);
  if (sub === "install" || sub === "add" || sub === "update" || sub === "upgrade" || sub === "i" || sub === "ci") {
    return result("dependency-install", name, sub);
  }

  let script: string | null = null;
  if (sub === "run" || sub === "run-script") {
    script = firstPositional(argv, argv.indexOf(sub) + 1, PACKAGE_VALUE_FLAGS);
  } else if (sub !== null && !PACKAGE_MANAGER_BUILTINS.has(sub) && (name === "yarn" || name === "bun")) {
    // Yarn and Bun execute a script for a bare non-builtin name.
    script = sub;
  }
  if (script !== null && isDeployScriptName(script)) return result("deploy", name, script);
  return result("shell", name, script ?? sub);
}

/** The index of the first positional token at or after `start`, or -1. */
function positionalIndex(argv: string[], start: number, valueFlags: readonly string[] = []): number {
  let index = start;
  while (index < argv.length) {
    const token = argv[index] ?? "";
    if (!token.startsWith("-")) return index;
    const flag = valueFlags.find((candidate) => token === candidate || token.startsWith(`${candidate}=`));
    index += flag === undefined ? 1 : token === flag ? 2 : 1;
  }
  return -1;
}

export { isScriptPath, firstScript };
