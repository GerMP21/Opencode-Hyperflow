import { join } from "node:path";

import { ArtifactRepository } from "../../core/artifacts/index.js";
import { hf_atomize_prd, hf_ingest_prd } from "../../tools/prd.js";
import { rootOf } from "./shared.js";

export interface LoadPrdCommandOptions { target: string; path: string; json?: boolean }

export type LoadPrdCommandResult =
  | { ok: false; command: "hf-load-prd"; message: string }
  | { ok: true; command: "hf-load-prd"; sourcePath: string; ingestion: Awaited<ReturnType<typeof hf_ingest_prd>>; atomization: Awaited<ReturnType<typeof hf_atomize_prd>>; prdDir: string };

export async function runLoadPrdCommand(options: LoadPrdCommandOptions): Promise<LoadPrdCommandResult> {
  const root = rootOf(options.target);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  if (state === null) {
    return { ok: false, command: "hf-load-prd" as const, message: "Run /hf-init first" };
  }
  const ingestion = await hf_ingest_prd({ targetDir: root, prdPath: options.path });
  const atomization = await hf_atomize_prd({ targetDir: root, sourcePath: ingestion.sourcePath, sourceRelativePath: ingestion.sourceRelativePath, raw: ingestion.raw, sections: ingestion.sections });
  await repository.writeState({ ...state, phase: atomization.questions.length > 0 ? "PRD_ATOMIZED" : "SPEC_DRAFTED", updatedAt: new Date().toISOString() });
  return { ok: true, command: "hf-load-prd" as const, sourcePath: ingestion.sourcePath, ingestion, atomization, prdDir: join(root, ".hyperflow", "prd") };
}
