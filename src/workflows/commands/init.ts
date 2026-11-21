import { stat } from "node:fs/promises";
import { join } from "node:path";

import { detectStack, promptForStack } from "../../adapters/stack-detection.js";
import { ArtifactRepository } from "../../core/artifacts/index.js";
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
    return { ok: false, command: "hf-init" as const, blockers: transition.blockers, stackStatus: stack.status, question: null, dirs, statePath: join(root, ".hyperflow", "state.json") };
  }

  await writeDefaultQualityGates(root);
  await writeBasicHandoff(root, transition.phaseAfter, stack.status === "detected" ? "Run hf-load-prd or hf-spec." : "Answer Q-0001 to select project stack.");
  const question = stack.status === "unknown" ? await stackQuestion(root, repository) : null;
  return { ok: true, command: "hf-init" as const, stackStatus: stack.status, question, dirs, statePath: join(root, ".hyperflow", "state.json") };
}

async function stackQuestion(root: string, repository: ArtifactRepository): Promise<{ id: string; path: string }>{
  const existingPath = join(root, ".hyperflow", "questions", "Q-0001.md");
  const exists = await stat(existingPath).then(() => true).catch(() => false);
  if (exists) return { id: "Q-0001", path: existingPath };
  const question = await promptForStack(root, repository);
  return { id: question.id, path: question.path };
}
