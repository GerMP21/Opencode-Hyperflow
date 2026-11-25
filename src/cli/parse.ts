export const COMMANDS = ["install", "uninstall", "doctor", "init", "status", "export", "metrics", "approvals"] as const;

export const ALIASES: Record<string, (typeof COMMANDS)[number]> = {
  "hf-init": "init",
  "hf-status": "status",
  "hf-export": "export",
  "hf-metrics": "metrics",
  "hf-approvals": "approvals",
};

const FLAG_OPTIONS = new Set(["global", "dry-run", "json", "force", "minimal", "remove-backups", "allow-unresolved", "html", "metrics", "help"]);
const VALUE_OPTIONS = new Set(["target", "output", "preset", "reason"]);

export type OptionValue = string | boolean;
export type Options = Record<string, OptionValue>;

export interface ParsedArguments {
  command: string;
  options: Options;
  /** Every positional argument, including the command. */
  arguments: string[];
}

export function parseArguments(argv: readonly string[]): ParsedArguments {
  const positionals: string[] = [];
  const options: Options = {};

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === undefined) {
      continue;
    }
    if (argument === "-h") {
      options.help = true;
      continue;
    }
    if (argument === "-g") {
      options.global = true;
      continue;
    }
    if (argument.startsWith("--")) {
      const separator = argument.indexOf("=");
      const name = separator === -1 ? argument.slice(2) : argument.slice(2, separator);
      const inline = separator === -1 ? undefined : argument.slice(separator + 1);
      if (VALUE_OPTIONS.has(name)) {
        const value = inline ?? argv[index + 1];
        if (value === undefined) {
          throw new Error(`Option --${name} requires a value`);
        }
        if (inline === undefined) {
          index += 1;
        }
        options[name] = value;
        continue;
      }
      if (!FLAG_OPTIONS.has(name)) {
        throw new Error(`Unknown option: --${name}`);
      }
      options[name] = inline === undefined ? true : inline;
      continue;
    }
    positionals.push(argument);
  }

  const requested = positionals[0] ?? "install";
  const command = ALIASES[requested] ?? requested;
  return { command, options, arguments: positionals };
}
