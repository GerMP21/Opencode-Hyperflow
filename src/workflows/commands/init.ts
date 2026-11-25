import { stat } from "node:fs/promises";
import { join } from "node:path";

import { detectStack, promptForStack } from "../../adapters/stack-detection.js";
import { ArtifactRepository } from "../../core/artifacts/index.js";
import {
  detectWorkspaceStacks,
  readWorkspaceManifest,
  writeWorkspaceManifest
} from "../../core/workspace.js";
import { kernelFor, requestPhaseTransition } from "../../core/workflow/command-transition.js";
import { ensureHyperflowDirs, projectName, rootOf, writeBasicHandoff, writeDefaultQualityGates } from "./shared.js";

export interface InitCommandOptions { target: string; json?: boolean }

export async function runInitCommand(options: InitCommandOptions) {
  const root = rootOf(options.target);
  const dirs = await ensureHyperflowDirs(root);
  const repository = new ArtifactRepository(root);
  const stack = await detectStack(root);
  const existing = await repository.readState();
  if (existing === null) {
    await kernelFor(root).bootstrap(projectName(root), "EMPTY");
  }

  const targetPhase = stack.status === "detected" ? "STACK_SELECTED" as const : "STACK_UNKNOWN" as const;
  const transition = await requestPhaseTransition(
    root,
    { command: "hf-init", targetPhase, operations: ["read", "edit-hyperflow"] },
    (state) => ({
      state: {
        ...state,
        project: {
          name: state.project.name,
          root,
          languages: stack.languages,
          frameworks: stack.frameworks,
          packageManager: stack.packageManager,
          ci: null,
          stackStatus: stack.status === "detected" ? "detected" as const : "unknown" as const
        }
      }
    })
  );

  if (!transition.ok) {
    return { ok: false, command: "hf-init" as const, blockers: transition.blockers, stackStatus: stack.status, question: null, workspaceStacks: null, dirs, statePath: join(root, ".hyperflow", "state.json") };
  }

  await writeDefaultQualityGates(root);
  await writeBasicHandoff(root, transition.phaseAfter, stack.status === "detected" ? "Run hf-load-prd or hf-spec." : "Answer Q-0001 to select project stack.");
  const question = stack.status === "unknown" ? await stackQuestion(root, repository) : null;
  const workspaceStacks = await detectAndPersistWorkspaceStacks(root);
  return { ok: true, command: "hf-init" as const, stackStatus: stack.status, question, workspaceStacks, dirs, statePath: join(root, ".hyperflow", "state.json") };
}

async function stackQuestion(root: string, repository: ArtifactRepository): Promise<{ id: string; path: string }>{
  const existingPath = join(root, ".hyperflow", "questions", "Q-0001.md");
  const exists = await stat(existingPath).then(() => true).catch(() => false);
  if (exists) return { id: "Q-0001", path: existingPath };
  const question = await promptForStack(root, repository);
  return { id: question.id, path: question.path };
}

/**
 * Detects every registered repository's stack and persists it with the
 * manifest. A single-repository project is left alone: its state already
 * carries the stack. One repository that cannot be read is reported as a
 * failure and does not discard the others or fail initialisation.
 */
async function detectAndPersistWorkspaceStacks(root: string): Promise<{
  detected: string[];
  failures: Array<{ name: string; reason: string }>;
} | null> {
  let manifest;
  try {
    manifest = await readWorkspaceManifest(root);
  } catch (error) {
    return { detected: [], failures: [{ name: "workspace", reason: error instanceof Error ? error.message : String(error) }] };
  }
  if (manifest.repositories.length < 2) return null;

  const report = await detectWorkspaceStacks({ targetDir: root });
  const byName = new Map(report.repositories.map((entry) => [entry.name, entry]));
  await writeWorkspaceManifest(root, {
    ...manifest,
    repositories: manifest.repositories.map((repository) => {
      const entry = byName.get(repository.name);
      return entry === undefined || entry.stack === null ? repository : { ...repository, stack: entry.stack };
    })
  });

  return {
    detected: report.repositories.filter((entry) => entry.stack !== null).map((entry) => entry.name),
    failures: report.repositories.flatMap((entry) =>
      entry.error === undefined ? [] : [{ name: entry.name, reason: entry.error }]
    )
  };
}
