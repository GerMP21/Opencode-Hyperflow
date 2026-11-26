/**
 * npm invocation that works the same on every platform.
 *
 * Under `npm run`, `npm_execpath` points at npm's own CLI, so the command can
 * be re-entered through the current Node process. That avoids Windows `.cmd`
 * resolution and shell re-parsing of paths with spaces. A direct `node`
 * invocation falls back to the binary (with a shell on Windows, where `npm` is
 * a `.cmd` shim).
 */

/**
 * @param {readonly string[]} args
 * @param {{ env?: Record<string, string | undefined>, platform?: NodeJS.Platform }} [options]
 * @returns {{ command: string, args: string[], shell: boolean }}
 */
export function npmInvocation(args, options = {}) {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const execpath = env.npm_execpath;
  const basename = typeof execpath === "string" ? (execpath.split(/[\\/]/).pop() ?? "") : "";
  const isNpmCli = /^npm-cli\.(?:js|cjs|mjs)$/.test(basename);
  if (isNpmCli && typeof execpath === "string") {
    return { command: process.execPath, args: [execpath, ...args], shell: false };
  }
  return { command: "npm", args: [...args], shell: platform === "win32" };
}
