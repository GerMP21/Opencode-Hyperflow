/**
 * The OpenCode 2 plugin entry point of an installed HyperFlow.
 *
 * The host loads a plugin from the directory named in `opencode.json`. That
 * directory holds a manifest and this file; the implementation itself lives in
 * the installed `opencode-hyperflow` package, which node resolves from the
 * project's `node_modules` because the plugin directory sits inside the
 * project.
 *
 * The re-export is the whole point: the package's default export is the plugin
 * definition, so the host gets the same plugin the package ships, with its
 * tools, commands, skills and session hooks, without a second copy of the
 * implementation in the project.
 */
export { default } from "opencode-hyperflow";
