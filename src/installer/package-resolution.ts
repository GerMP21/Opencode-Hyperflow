import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { PLUGIN_PACKAGE_NAME } from "./config-merge.js";

/**
 * Whether an installed plugin directory can load the implementation package.
 *
 * The host loads the plugin from `.opencode/plugins/hyperflow`, whose entry is
 * a re-export of `opencode-hyperflow`. Node resolves that specifier from the
 * plugin directory, so the package must be installed in the project. A
 * directory that cannot resolve it is a registration the host loads into
 * nothing, which is why both the installer and `doctor` treat it as a failure.
 *
 * Resolution uses `createRequire` from the plugin directory, so it walks the
 * same `node_modules` chain Node does: a hoisted dependency in a workspace or
 * a monorepo passes exactly as it would at load time.
 */
export interface PluginPackageResolution {
  /** True when `opencode-hyperflow/package.json` resolves from the plugin directory. */
  resolved: boolean;
  /** The resolved manifest path, or null when the package does not resolve. */
  resolvedPath: string | null;
  /** The exact command that makes the package resolvable. */
  command: string;
}

export function resolvePluginPackage(pluginDirectory: string): PluginPackageResolution {
  const command = `npm install --save-dev ${PLUGIN_PACKAGE_NAME}`;
  try {
    const resolvedPath = createRequire(join(pluginDirectory, "package.json")).resolve(`${PLUGIN_PACKAGE_NAME}/package.json`);
    // Node caches a successful lookup for the life of the process. Confirm the
    // file is still there so a dependency removed after the first check is not
    // reported as resolvable.
    if (!existsSync(resolvedPath)) {
      return { resolved: false, resolvedPath: null, command };
    }
    return { resolved: true, resolvedPath, command };
  } catch {
    return { resolved: false, resolvedPath: null, command };
  }
}

/** The failure text shared by the installer and `doctor`. */
export function unresolvedPluginPackageMessage(pluginDirectoryPath: string, resolution: PluginPackageResolution): string {
  return (
    `The plugin directory ${pluginDirectoryPath} cannot resolve ${PLUGIN_PACKAGE_NAME}, ` +
    `so the OpenCode host cannot load HyperFlow. Add it to the project first: ${resolution.command}`
  );
}
