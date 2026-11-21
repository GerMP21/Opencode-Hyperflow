import { join } from "node:path";

import { ArtifactRepository } from "../../core/artifacts/index.js";
import { checkPhaseTransition, requestPhaseTransition } from "../../core/workflow/command-transition.js";
import { hf_atomize_prd, hf_ingest_prd } from "../../tools/prd.js";
import { rootOf } from "./shared.js";

export interface LoadPrdCommandOptions { target: string; path: string; json?: boolean }

export type LoadPrdCommandResult =
  | { ok: false; command: "hf-load-prd"; message: string; blockers?: Array<{ code: string; message: string }>; kernel?: { phaseAfter: string; state: unknown } }
  | { ok: true; command: "hf-load-prd"; sourcePath: string; ingestion: Awaited<ReturnType<typeof hf_ingest_prd>>; atomization: Awaited<ReturnType<typeof hf_atomize_prd>>; prdDir: string; blockers: Array<{ code: string; message: string }> };

export async function runLoadPrdCommand(options: LoadPrdCommandOptions): Promise<LoadPrdCommandResult> {
  const root = rootOf(options.target);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  if (state === null) {
    return { ok: false, command: "hf-load-prd" as const, message: "Run /hf-init first" };
  }

  const capture = { command: "hf-load-prd.capture", targetPhase: "PRD_CAPTURED" as const, operations: ["read", "edit-hyperflow"] };
  const preflight = await checkPhaseTransition(root, capture);
  if (!preflight.ok) {
    return {
      ok: false,
      command: "hf-load-prd" as const,
      message: preflight.blockers.map((blocker) => blocker.message).join(" "),
      blockers: preflight.blockers,
      kernel: { phaseAfter: preflight.phaseAfter, state: null }
    };
  }

  const ingestion = await hf_ingest_prd({ targetDir: root, prdPath: options.path });
  const captured = await requestPhaseTransition(root, capture, (current) => ({ state: current }));
  if (!captured.ok) {
    return {
      ok: false,
      command: "hf-load-prd" as const,
      message: captured.blockers.map((blocker) => blocker.message).join(" "),
      blockers: captured.blockers,
      kernel: { phaseAfter: captured.phaseAfter, state: captured.state }
    };
  }

  const atomization = await hf_atomize_prd({ targetDir: root, sourcePath: ingestion.sourcePath, sourceRelativePath: ingestion.sourceRelativePath, raw: ingestion.raw, sections: ingestion.sections });
  const targetPhase = atomization.questions.length > 0 ? "PRD_ATOMIZED" as const : "SPEC_DRAFTED" as const;
  const transition = await requestPhaseTransition(
    root,
    { command: "hf-load-prd", targetPhase, operations: ["read", "edit-hyperflow"], artifactsChanged: [{ path: ".hyperflow/prd/source.md", action: "created" }, { path: ".hyperflow/prd/index.json", action: "created" }] },
    (current) => ({ state: current })
  );

  if (!transition.ok) {
    return {
      ok: false,
      command: "hf-load-prd" as const,
      message: transition.blockers.map((blocker) => blocker.message).join(" "),
      blockers: transition.blockers,
      kernel: { phaseAfter: transition.phaseAfter, state: transition.state }
    };
  }

  return {
    ok: true,
    command: "hf-load-prd" as const,
    sourcePath: ingestion.sourcePath,
    ingestion,
    atomization,
    prdDir: join(root, ".hyperflow", "prd"),
    blockers: []
  };
}
