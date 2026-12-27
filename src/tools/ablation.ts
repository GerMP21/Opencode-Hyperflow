import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { isInsideDirectory, relativePosix } from "../core/paths.js";

import type ts from "typescript";
import { z } from "zod";

import { ArtifactRepository, atomicWriteJson } from "../core/artifacts/index.js";
import { CURRENT_SCHEMA_VERSION } from "../core/schemas/index.js";
import { hf_run_tests, type TestRunResult } from "./testing.js";

type TypeScriptApi = typeof import("typescript");
type SupportedFunction = ts.FunctionDeclaration | ts.MethodDeclaration | ts.FunctionExpression | ts.ArrowFunction;

export type AblationMutationKind = "throw-error" | "return-undefined";

const MutationSchema = z.object({
  file: z.string().min(1),
  target: z.string().min(1),
  kind: z.enum(["throw-error", "return-undefined"])
}).strict();

const AblationRunSchema = z.object({
  version: z.literal(CURRENT_SCHEMA_VERSION),
  target: z.string().min(1),
  targetFile: z.string().min(1),
  ablation: z.string().min(1),
  command: z.string().min(1).nullable(),
  mode: z.enum(["ast", "patch"]),
  modeReason: z.string().min(1).nullable(),
  mutation: MutationSchema.nullable(),
  status: z.enum(["sensitive", "weak", "setup-required", "error"]),
  testsFailedAsExpected: z.boolean(),
  meaningfulCoverage: z.boolean(),
  restore: z.object({ active: z.boolean(), preHash: z.string().min(1), postHash: z.string().min(1), preDiff: z.string(), postDiff: z.string(), restored: z.boolean() }).strict(),
  result: z.unknown().nullable(),
  error: z.string().min(1).nullable(),
  generatedAt: z.string().datetime({ offset: true })
}).strict();

export type AblationRun = z.infer<typeof AblationRunSchema>;

export interface RunAblationOptions {
  targetDir: string;
  target: string;
  targetFile: string;
  find: string;
  replace: string;
  command?: string | null;
  timeoutMs?: number;
  crashAfterPatch?: boolean;
}

export interface RunAblationResult {
  ok: boolean;
  status: AblationRun["status"];
  path: string;
  run: AblationRun;
}

export interface PlanAblationMutationOptions {
  targetDir: string;
  targetFile: string;
  target: string;
}

export interface AblationMutation {
  mode: "ast";
  file: string;
  target: string;
  functionName: string;
  kind: AblationMutationKind;
  source: string;
}

export type AblationMutationPlan = { ok: true; mutation: AblationMutation } | { ok: false; reason: string };

/**
 * Resolve the TypeScript compiler from the TARGET project and build an AST-level mutant
 * for a named function. Returns a reason instead of throwing when the target cannot be
 * mutated structurally, so the caller can fall back to the string patch path.
 */
export async function planAblationMutation(options: PlanAblationMutationOptions): Promise<AblationMutationPlan> {
  const root = resolve(options.targetDir);
  const absoluteTarget = resolve(root, options.targetFile);
  if (!isInsideDirectory(root, absoluteTarget)) return { ok: false, reason: "target-outside-project" };
  const extension = extname(absoluteTarget).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.includes(extension)) return { ok: false, reason: `unsupported-source-type:${extension || "<none>"}` };
  const api = await loadTypeScript(root);
  if (api === null) return { ok: false, reason: "typescript-unavailable" };
  let source: string;
  try {
    source = await readFile(absoluteTarget, "utf8");
  } catch {
    return { ok: false, reason: "target-unreadable" };
  }
  const fileName = relativePosix(root, absoluteTarget);
  const compilerOptions = compilerOptionsFor(api);
  if (hasErrors(api, api.transpileModule(source, { compilerOptions, fileName, reportDiagnostics: true }))) {
    return { ok: false, reason: "target-parse-error" };
  }
  const name = functionNameFromTarget(options.target);
  if (name === null) return { ok: false, reason: "target-has-no-function-name" };
  const sourceFile = api.createSourceFile(absoluteTarget, source, api.ScriptTarget.Latest, true, scriptKindFor(api, extension));
  const located = locateFunction(api, sourceFile, name);
  if (located === null) return { ok: false, reason: "function-not-found" };
  const isTypeScript = extension === ".ts" || extension === ".tsx";
  const replacement = replacementBody(api, sourceFile, source, located.node, located.body, name, isTypeScript);
  const bodyStart = located.body.getStart(sourceFile);
  const bodyEnd = located.body.getEnd();
  const patched = `${source.slice(0, bodyStart)}${replacement.text}${source.slice(bodyEnd)}`;
  if (hasErrors(api, api.transpileModule(patched, { compilerOptions, fileName, reportDiagnostics: true }))) {
    return { ok: false, reason: "mutant-parse-error" };
  }
  return { ok: true, mutation: { mode: "ast", file: fileName, target: options.target, functionName: name, kind: replacement.kind, source: patched } };
}

export async function hf_run_ablation(options: RunAblationOptions): Promise<RunAblationResult> {
  const root = resolve(options.targetDir);
  const absoluteTarget = resolve(root, options.targetFile);
  if (!isInsideDirectory(root, absoluteTarget)) throw new Error("Ablation target must stay inside targetDir.");
  if (options.find === "") throw new Error("Ablation requires a non-empty find string.");

  const plan = await planAblationMutation({ targetDir: root, targetFile: options.targetFile, target: options.target });
  const mode: AblationRun["mode"] = plan.ok ? "ast" : "patch";
  const modeReason = plan.ok ? null : plan.reason;

  const repository = new ArtifactRepository(root);
  const original = await readFile(absoluteTarget, "utf8");
  if (!plan.ok && !original.includes(options.find)) throw new Error(`Ablation target did not contain requested text: ${options.find}`);
  const preHash = hash(original);
  const preDiff = await gitDiff(root, options.targetFile);
  const generatedAt = new Date().toISOString();
  let result: TestRunResult | null = null;
  let error: string | null = null;
  let command = options.command;

  try {
    const patched = plan.ok ? plan.mutation.source : original.replace(options.find, options.replace);
    await writeFile(absoluteTarget, patched, "utf8");
    if (options.crashAfterPatch === true) throw new Error("Injected ablation crash after patch.");
    const testMap = await repository.readTestMap();
    command = command ?? testMap?.unit ?? testMap?.integration ?? null;
    if (command !== null) result = await hf_run_tests({ targetDir: root, command, timeoutMs: options.timeoutMs ?? 120_000, logName: "ablation" });
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  } finally {
    await writeFile(absoluteTarget, original, "utf8");
  }

  const restored = await readFile(absoluteTarget, "utf8");
  const postHash = hash(restored);
  const postDiff = await gitDiff(root, options.targetFile);
  const restore = { active: true, preHash, postHash, preDiff, postDiff, restored: postHash === preHash && postDiff === preDiff };
  if (!restore.restored) throw new Error("Ablation restore guard failed: post-run source differs from pre-run source.");

  const testsFailedAsExpected = result?.ok === false;
  const status = command === null ? "setup-required" : error !== null && result === null ? "error" : testsFailedAsExpected ? "sensitive" : "weak";
  const mutation = plan.ok ? { file: relativePosix(root, absoluteTarget), target: options.target, kind: plan.mutation.kind } : null;
  const ablation = plan.ok ? short(`${plan.mutation.functionName} body -> ${plan.mutation.kind}`) : `${short(options.find)} -> ${short(options.replace)}`;
  const run = AblationRunSchema.parse({
    version: CURRENT_SCHEMA_VERSION,
    target: options.target,
    targetFile: relativePosix(root, absoluteTarget),
    ablation,
    command: command ?? null,
    mode,
    modeReason,
    mutation,
    status,
    testsFailedAsExpected,
    meaningfulCoverage: testsFailedAsExpected,
    restore,
    result,
    error,
    generatedAt
  });
  const path = join(root, ".hyperflow", "ablation", "latest.json");
  await mkdir(join(root, ".hyperflow", "ablation"), { recursive: true });
  await atomicWriteJson(path, run);
  await incrementMetric(repository, "ablationRuns");
  return { ok: status === "sensitive", status, path, run };
}

const SUPPORTED_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];

async function loadTypeScript(root: string): Promise<TypeScriptApi | null> {
  try {
    const requireFromTarget = createRequire(join(root, "package.json"));
    const resolved = requireFromTarget.resolve("typescript");
    // Only accept a compiler installed in the target's own node_modules chain. Global
    // folders (NODE_PATH, ~/.node_modules) belong to the machine, not the project, and
    // accepting them would make the mutation mode depend on where the run happens.
    if (!isInProjectNodeModules(root, resolved)) return null;
    const imported: unknown = await import(pathToFileURL(resolved).href);
    const candidate = typeof imported === "object" && imported !== null && "default" in imported ? (imported as { default: unknown }).default : imported;
    return isTypeScriptApi(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function isInProjectNodeModules(root: string, resolvedPath: string): boolean {
  let current = root;
  for (;;) {
    if (resolvedPath.startsWith(join(current, "node_modules") + sep)) return true;
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

function isTypeScriptApi(value: unknown): value is TypeScriptApi {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { createSourceFile?: unknown; transpileModule?: unknown };
  return typeof candidate.createSourceFile === "function" && typeof candidate.transpileModule === "function";
}

function scriptKindFor(api: TypeScriptApi, extension: string): ts.ScriptKind {
  switch (extension) {
    case ".ts": return api.ScriptKind.TS;
    case ".tsx": return api.ScriptKind.TSX;
    case ".jsx": return api.ScriptKind.JSX;
    default: return api.ScriptKind.JS;
  }
}

function compilerOptionsFor(api: TypeScriptApi): ts.CompilerOptions {
  // Structural mutants are plain statements (`throw` or a void `return`), which are
  // assignable in every declaration position. The validation pass only needs the
  // syntactic settings, so it deliberately ignores project-specific rootDir/outDir
  // options that would reject a single-file transpile for unrelated reasons.
  return { allowJs: true, target: api.ScriptTarget.Latest, module: api.ModuleKind.NodeNext, moduleResolution: api.ModuleResolutionKind.NodeNext, noEmit: true };
}

function functionNameFromTarget(target: string): string | null {
  const segments = target.split(/[.#/\s]+/).map((segment) => segment.trim()).filter((segment) => segment !== "");
  return segments.length === 0 ? null : segments[segments.length - 1] ?? null;
}

function locateFunction(api: TypeScriptApi, sourceFile: ts.SourceFile, name: string): { node: SupportedFunction; body: ts.Block } | null {
  let match: { node: SupportedFunction; body: ts.Block } | null = null;
  const visit = (node: ts.Node): void => {
    if (match !== null) return;
    if (api.isFunctionDeclaration(node) && node.name?.text === name && node.body !== undefined) {
      match = { node, body: node.body };
      return;
    }
    if (api.isMethodDeclaration(node) && node.body !== undefined && propertyName(api, node.name) === name) {
      match = { node, body: node.body };
      return;
    }
    if (api.isVariableDeclaration(node) && api.isIdentifier(node.name) && node.name.text === name) {
      const initializer = node.initializer;
      if (initializer !== undefined && api.isArrowFunction(initializer) && api.isBlock(initializer.body)) {
        match = { node: initializer, body: initializer.body };
        return;
      }
      if (initializer !== undefined && api.isFunctionExpression(initializer)) {
        match = { node: initializer, body: initializer.body };
        return;
      }
    }
    api.forEachChild(node, visit);
  };
  api.forEachChild(sourceFile, visit);
  return match;
}

function propertyName(api: TypeScriptApi, name: ts.PropertyName): string | null {
  if (api.isIdentifier(name) || api.isStringLiteral(name) || api.isNumericLiteral(name)) return name.text;
  return null;
}

function returnsVoid(api: TypeScriptApi, fn: SupportedFunction, body: ts.Block): boolean {
  if (fn.type !== undefined) return fn.type.kind === api.SyntaxKind.VoidKeyword || fn.type.kind === api.SyntaxKind.UndefinedKeyword;
  return !hasValueReturn(api, body);
}

function hasValueReturn(api: TypeScriptApi, body: ts.Block): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (api.isReturnStatement(node) && node.expression !== undefined) {
      found = true;
      return;
    }
    if (isNestedFunction(api, node)) return;
    api.forEachChild(node, visit);
  };
  api.forEachChild(body, visit);
  return found;
}

function isNestedFunction(api: TypeScriptApi, node: ts.Node): boolean {
  return api.isFunctionDeclaration(node) || api.isFunctionExpression(node) || api.isArrowFunction(node) || api.isMethodDeclaration(node) || api.isConstructorDeclaration(node) || api.isGetAccessorDeclaration(node) || api.isSetAccessorDeclaration(node);
}

function replacementBody(api: TypeScriptApi, sourceFile: ts.SourceFile, source: string, fn: SupportedFunction, body: ts.Block, name: string, isTypeScript: boolean): { text: string; kind: AblationMutationKind } {
  const voidReturn = returnsVoid(api, fn, body);
  const kind: AblationMutationKind = voidReturn ? "return-undefined" : "throw-error";
  const statement = voidReturn
    ? isTypeScript ? "return undefined as never;" : "return undefined;"
    : `throw new Error(${JSON.stringify(`hyperflow ablation: ${name} disabled`)});`;
  const start = body.getStart(sourceFile);
  const lineStart = source.lastIndexOf("\n", start - 1) + 1;
  const indent = /^[ \t]*/.exec(source.slice(lineStart, start))?.[0] ?? "";
  return { kind, text: `{\n${indent}  ${statement}\n${indent}}` };
}

function hasErrors(api: TypeScriptApi, output: ts.TranspileOutput): boolean {
  return (output.diagnostics ?? []).some((diagnostic) => diagnostic.category === api.DiagnosticCategory.Error);
}

function gitDiff(root: string, targetFile: string): Promise<string> {
  return new Promise((resolveDiff) => {
    const child = spawn("git", ["diff", "--", targetFile], { cwd: root, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.on("error", (err) => resolveDiff(`git diff unavailable: ${err.message}`));
    child.on("close", (code) => resolveDiff(code === 0 ? stdout : `git diff exited ${code}: ${stderr}`));
  });
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function short(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 80) || "<empty>";
}

async function incrementMetric(repository: ArtifactRepository, metric: "ablationRuns"): Promise<void> {
  const state = await repository.readState();
  if (state === null) return;
  await repository.writeState({ ...state, updatedAt: new Date().toISOString(), metrics: { ...state.metrics, [metric]: state.metrics[metric] + 1 } });
}
