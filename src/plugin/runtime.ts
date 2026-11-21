import { resolve } from "node:path";

import { ArtifactRepository } from "../core/artifacts/index.js";
import { WorkflowKernel } from "../core/workflow/index.js";

/**
 * Host-facing runtime for the plugin.
 *
 * This module is the boundary between the OpenCode host and HyperFlow's
 * host-free core: it turns a host location into the project root that every
 * pure tool and command operates on, and hands out the artifact repository
 * and the workflow kernel for that root.
 *
 * Everything below `src/plugin/` is host-aware; everything above it is not.
 */

export interface PluginRuntime {
  /** The directory the host is currently operating in. */
  readonly root: string;
  /** Resolves the effective project root, honouring an explicit target. */
  resolveRoot(targetDir?: string | null): string;
  /** An artifact repository rooted at the effective project root. */
  repository(targetDir?: string | null): ArtifactRepository;
  /** A workflow kernel rooted at the effective project root. */
  kernel(targetDir?: string | null): WorkflowKernel;
}

export function createRuntime(locationDirectory: string): PluginRuntime {
  const root = resolve(locationDirectory);

  const resolveRoot = (targetDir?: string | null): string => {
    if (targetDir === undefined || targetDir === null || targetDir.trim() === "") return root;
    return resolve(targetDir);
  };

  return {
    root,
    resolveRoot,
    repository: (targetDir?: string | null) => new ArtifactRepository(resolveRoot(targetDir)),
    kernel: (targetDir?: string | null) =>
      new WorkflowKernel(resolveRoot(targetDir), { repository: new ArtifactRepository(resolveRoot(targetDir)) }),
  };
}
