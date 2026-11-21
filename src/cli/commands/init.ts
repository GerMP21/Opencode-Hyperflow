import { stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

import { detectProjectConventions, type ProjectConventions } from "../../adapters/project-conventions.js";
import { detectStack, promptForStack } from "../../adapters/stack-detection.js";
import { atomicWriteFile, atomicWriteJson, ArtifactRepository } from "../../core/artifacts/index.js";
import { createInitialState } from "../../core/schemas/index.js";
import { ensureHyperflowTree } from "../../installer/install.js";

export interface InitCliOptions {
  target: string;
}

export interface InitCliResult {
  ok: boolean;
  command: "init";
  target: string;
  alreadyInitialized: boolean;
  createdDirectories: string[];
  stack: {
    status: "detected" | "unknown";
    languages: string[];
    frameworks: string[];
    packageManager: string | null;
  };
  conventions: ProjectConventions | null;
  question: { id: string; path: string } | null;
  statePath: string;
  nextAction: string;
}

const DEFAULT_GATES = {
  version: 1,
  gates: [
    { id: "typecheck", name: "Type check", status: "pending", command: null, required: false, lastRunAt: null, details: null },
    { id: "lint", name: "Lint", status: "pending", command: null, required: false, lastRunAt: null, details: null },
    { id: "unit", name: "Unit tests", status: "pending", command: null, required: true, lastRunAt: null, details: null },
  ],
} as const;

/**
 * `init` creates the `.hyperflow/` state, artifact folders and default quality
 * gates, and detects the stack and conventions. It is idempotent: a second run
 * reports that initialization already completed and writes nothing.
 */
export async function runInitCli(options: InitCliOptions): Promise<InitCliResult> {
  const root = resolve(options.target);
  const repository = new ArtifactRepository(root);
  const statePath = join(root, ".hyperflow", "state.json");
  const stack = await detectStack(root);
  const stackSummary = {
    status: stack.status,
    languages: stack.languages,
    frameworks: stack.frameworks,
    packageManager: stack.packageManager,
  } satisfies InitCliResult["stack"];

  const existing = await repository.readState().catch(() => null);
  if (existing !== null && existing.phase !== "INITIALIZED") {
    return {
      ok: true,
      command: "init",
      target: root,
      alreadyInitialized: true,
      createdDirectories: [],
      stack: stackSummary,
      conventions: await safeConventions(root),
      question: null,
      statePath,
      nextAction: "Initialization already completed; existing state and artifacts were left untouched.",
    };
  }

  const createdDirectories = await ensureHyperflowTree(root);
  const conventions = await safeConventions(root);
  const now = new Date().toISOString();
  const projectName = basename(root) || "project";
  const initial = createInitialState(projectName, now);
  const phase = stack.status === "detected" ? "STACK_SELECTED" as const : "STACK_UNKNOWN" as const;
  await repository.writeState({
    ...initial,
    phase,
    updatedAt: now,
    project: {
      ...initial.project,
      name: projectName,
      root,
      languages: stack.languages,
      frameworks: stack.frameworks,
      packageManager: stack.packageManager,
      ci: null,
      stackStatus: stack.status === "detected" ? "detected" as const : "unknown" as const,
    },
  });

  const gatesPath = join(root, ".hyperflow", "quality-gates.json");
  if (!(await fileExists(gatesPath))) {
    await atomicWriteJson(gatesPath, DEFAULT_GATES);
  }

  const handoffPath = join(root, ".hyperflow", "handoff.md");
  if (!(await fileExists(handoffPath))) {
    await atomicWriteFile(handoffPath, [
      "# HyperFlow Handoff",
      "",
      `Phase: ${phase}`,
      "",
      "## Next action",
      "",
      stack.status === "detected" ? "Run hf-load-prd or hf-spec." : "Answer Q-0001 to select the project stack.",
      "",
    ].join("\n"));
  }

  const question = stack.status === "unknown"
    ? await promptForStack(root, repository).then((created) => ({ id: created.id, path: created.path })).catch(() => null)
    : null;

  return {
    ok: true,
    command: "init",
    target: root,
    alreadyInitialized: false,
    createdDirectories,
    stack: stackSummary,
    conventions,
    question,
    statePath,
    nextAction: stack.status === "detected" ? "Run hf-load-prd or hf-spec." : "Answer the recorded stack question, then re-run init.",
  };
}

async function safeConventions(root: string): Promise<ProjectConventions | null> {
  try {
    return await detectProjectConventions(root);
  } catch {
    return null;
  }
}

async function fileExists(path: string): Promise<boolean> {
  return stat(path).then(() => true).catch(() => false);
}
