export const COMMANDS = ["install", "uninstall", "doctor", "init", "status", "export", "metrics"] as const;

export const ALIASES: Record<string, (typeof COMMANDS)[number]> = {
  "hf-init": "init",
  "hf-status": "status",
  "hf-export": "export",
  "hf-metrics": "metrics",
};

const FLAG_OPTIONS = new Set(["global", "dry-run", "json", "force", "minimal", "remove-backups", "html", "help"]);
const VALUE_OPTIONS = new Set(["target", "output", "preset"]);

export type OptionValue = string | boolean;
export type Options = Record<string, OptionValue>;

export function parseArguments(argv: readonly string[]): { command: string; options: Options } {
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
  return { command, options };
}
