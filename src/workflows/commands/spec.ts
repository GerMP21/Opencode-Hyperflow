import { join } from "node:path";

import { ArtifactRepository, atomicWriteFile } from "../../core/artifacts/index.js";
import { hf_atomize_prd, hf_write_atomic_spec, parsePrdSections } from "../../tools/prd.js";
import { rootOf } from "./shared.js";

export interface SpecCommandOptions { target: string; prd?: string; text?: string; json?: boolean }

export async function runSpecCommand(options: SpecCommandOptions) {
  const root = rootOf(options.target);
  const text = options.text ?? options.prd ?? "";
  if (text.trim() === "") throw new Error("hf-spec requires PRD text.");
  const snippetPath = join(root, ".hyperflow", "prd", `snippet-${Date.now()}.md`);
  await atomicWriteFile(snippetPath, text.endsWith("\n") ? text : `${text}\n`);
  const sections = parsePrdSections(text, snippetPath.replace(`${root}/`, ""));
  const atomization = await hf_atomize_prd({ targetDir: root, sourcePath: snippetPath, sourceRelativePath: snippetPath.replace(`${root}/`, ""), raw: text, sections });
  if (atomization.specs.length < 2) {
    await hf_write_atomic_spec({ targetDir: root, title: sections[0]?.title ?? "Captured product intent", source: `${snippetPath.replace(`${root}/`, "")}#document`, acceptanceCriteria: ["Captured product intent is reviewed before planning."], body: [`# ${sections[0]?.title ?? "Captured product intent"}`, "", text.trim(), ""].join("\n") });
  }
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  if (state !== null) {
    await repository.writeState({ ...state, phase: atomization.questions.length > 0 ? "SPEC_BLOCKED" : "SPEC_DRAFTED", updatedAt: new Date().toISOString() });
  }
  return { ok: true, command: "hf-spec" as const, snippetPath, atomization, specs: atomization.specs, questions: atomization.questions, decisions: atomization.decisions };
}
