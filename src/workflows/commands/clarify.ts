import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { ArtifactRepository } from "../../core/artifacts/index.js";
import { hf_resolve_question } from "../../tools/hf_resolve_question.js";
import { readQuestions, rootOf } from "./shared.js";

export async function runClarifyCommand(options: { target: string; answers?: Record<string, string>; answerFile?: string; json?: boolean }) {
  const root = rootOf(options.target);
  const answers = options.answers ?? await readAnswers(root, options.answerFile);
  const resolved = [];
  for (const [questionId, answer] of Object.entries(answers)) resolved.push(await hf_resolve_question({ targetDir: root, questionId, answer }));
  const unresolved = (await readQuestions(root)).filter((question) => question.frontmatter.status === "unresolved").map((question) => question.frontmatter.id);
  const repository = new ArtifactRepository(root);
  const state = await repository.readState();
  const phaseAfter = unresolved.length === 0 ? "SPEC_CONFIRMED" : "SPEC_BLOCKED";
  const next = state === null ? null : await repository.writeState({ ...state, phase: phaseAfter, updatedAt: new Date().toISOString(), approvals: { ...state.approvals, specsApproved: unresolved.length === 0 } });
  return { ok: true, command: "hf-clarify" as const, resolved, unresolved, kernel: { phaseAfter, state: next } };
}

async function readAnswers(root: string, answerFile: string | undefined): Promise<Record<string, string>> {
  if (answerFile === undefined) return {};
  const parsed = JSON.parse(await readFile(resolve(root, answerFile), "utf8")) as { answers?: Record<string, string> };
  return parsed.answers ?? {};
}
