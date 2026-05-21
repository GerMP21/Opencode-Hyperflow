import { join, resolve } from "node:path";

import { ArtifactRepository } from "../../core/artifacts/index.js";
import { hf_atomize_prd, hf_ingest_prd } from "../../tools/prd.js";
import { rootOf } from "./shared.js";

export interface LoadPrdCommandOptions { target: string; path: string; json?: boolean }

export async function runLoadPrdCommand(options: LoadPrdCommandOptions) {
  const root = rootOf(options.target);
  const ingestion = await hf_ingest_prd({ targetDir: root, prdPath: options.path });
  const atomization = await hf_atomize_prd({ targetDir: root, sourcePath: ingestion.sourcePath, sourceRelativePath: ingestion.sourceRelativePath, raw: ingestion.raw, sections: ingestion.sections });
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  if (state !== null) {
    await repository.writeState({ ...state, phase: atomization.questions.length > 0 ? "PRD_ATOMIZED" : "SPEC_DRAFTED", updatedAt: new Date().toISOString() });
  }
  return { ok: true, command: "hf-load-prd" as const, sourcePath: resolve(root, options.path), ingestion, atomization, prdDir: join(root, ".hyperflow", "prd") };
}
