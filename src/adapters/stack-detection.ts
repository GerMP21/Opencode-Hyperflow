import { readdir, readFile, stat } from "node:fs/promises";
import { basename, extname, join, relative, resolve } from "node:path";
import { z } from "zod";

import { ArtifactRepository } from "../core/artifacts/index.js";

const packageJsonSchema = z.object({
  name: z.string().optional(),
  scripts: z.record(z.string(), z.string()).optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  peerDependencies: z.record(z.string(), z.string()).optional()
}).passthrough();

export const StackDetectionSchema = z.object({
  status: z.enum(["detected", "unknown"]),
  targetDir: z.string().min(1),
  languages: z.array(z.string().min(1)),
  frameworks: z.array(z.string().min(1)),
  packageManager: z.string().min(1).nullable(),
  testRunners: z.array(z.string().min(1)),
  buildTools: z.array(z.string().min(1)),
  missingDependencies: z.array(z.string().min(1)),
  evidence: z.array(z.string().min(1)),
  questions: z.array(z.string().min(1))
}).strict();

export type StackDetection = z.infer<typeof StackDetectionSchema>;

export interface StackQuestionArtifact {
  id: string;
  path: string;
  title: string;
}

export async function detectStack(targetDir: string): Promise<StackDetection> {
  const root = resolve(targetDir);
  const evidence: string[] = [];
  const languages = new Set<string>();
  const frameworks = new Set<string>();
  const testRunners = new Set<string>();
  const buildTools = new Set<string>();
  const missingDependencies = new Set<string>();
  let packageManager: string | null = null;

  if (!(await exists(root))) {
    throw new Error(`Stack detection target does not exist: ${root}`);
  }

  const files = await listFiles(root);
  const visibleFiles = files.filter((file) => !isIgnoredPath(relative(root, file)) && basename(file) !== ".gitkeep");

  if (await exists(join(root, "package.json"))) {
    evidence.push("package.json");
    const packageJson = packageJsonSchema.parse(JSON.parse(await readFile(join(root, "package.json"), "utf8")));
    const dependencies = { ...packageJson.dependencies, ...packageJson.devDependencies, ...packageJson.peerDependencies };
    const scripts = packageJson.scripts ?? {};
    languages.add(hasDependency(dependencies, "typescript") || files.some((file) => [".ts", ".tsx"].includes(extname(file))) ? "TypeScript" : "JavaScript");
    packageManager = await detectPackageManager(root);

    if (hasDependency(dependencies, "vite") || await exists(join(root, "vite.config.ts")) || await exists(join(root, "vite.config.js"))) {
      frameworks.add("Vite");
      buildTools.add("Vite");
    }
    if (hasDependency(dependencies, "next") || await exists(join(root, "next.config.js")) || await exists(join(root, "next.config.mjs"))) {
      frameworks.add("Next.js");
    }
    if (hasDependency(dependencies, "express")) {
      frameworks.add("Express");
    }
    if (hasDependency(dependencies, "fastify")) {
      frameworks.add("Fastify");
    }
    if (hasDependency(dependencies, "vitest") || Object.values(scripts).some((script) => script.includes("vitest"))) {
      testRunners.add("Vitest");
    }
    if (hasDependency(dependencies, "jest") || Object.values(scripts).some((script) => script.includes("jest"))) {
      testRunners.add("Jest");
    }
    if (hasDependency(dependencies, "eslint") || scripts.lint !== undefined) {
      buildTools.add("ESLint");
    }
    if (hasDependency(dependencies, "typescript") || scripts.typecheck !== undefined) {
      buildTools.add("TypeScript");
    }
    if (testRunners.size === 0 && (frameworks.has("Vite") || frameworks.has("Express") || languages.has("TypeScript"))) {
      missingDependencies.add("vitest");
    }
  }

  if (await exists(join(root, "requirements.txt")) || await exists(join(root, "pyproject.toml"))) {
    languages.add("Python");
    evidence.push((await exists(join(root, "pyproject.toml"))) ? "pyproject.toml" : "requirements.txt");
    const pythonText = `${await readOptional(join(root, "requirements.txt"))}\n${await readOptional(join(root, "pyproject.toml"))}`;
    if (/fastapi/i.test(pythonText)) {
      frameworks.add("FastAPI");
    }
    if (/django/i.test(pythonText) || await exists(join(root, "manage.py"))) {
      frameworks.add("Django");
    }
    if (/pytest/i.test(pythonText) || files.some((file) => basename(file).startsWith("test_") || basename(file).endsWith("_test.py"))) {
      testRunners.add("pytest");
    } else {
      missingDependencies.add("pytest");
    }
    if (frameworks.has("FastAPI") && !/httpx/i.test(pythonText)) {
      missingDependencies.add("httpx");
    }
  }

  if (await exists(join(root, "go.mod"))) {
    languages.add("Go");
    evidence.push("go.mod");
    testRunners.add("go test");
  }

  if (await exists(join(root, "Cargo.toml"))) {
    languages.add("Rust");
    evidence.push("Cargo.toml");
    testRunners.add("cargo test");
    const cargo = await readFile(join(root, "Cargo.toml"), "utf8");
    if (!/proptest\s*=/.test(cargo)) {
      missingDependencies.add("proptest");
    }
  }

  const questions = visibleFiles.length === 0 || languages.size === 0
    ? ["Which language and framework should HyperFlow target for this empty or unrecognized repository?", "Which test runner should be treated as canonical?"]
    : [];
  const status = languages.size === 0 ? "unknown" : "detected";

  return StackDetectionSchema.parse({
    status,
    targetDir: root,
    languages: [...languages],
    frameworks: [...frameworks],
    packageManager,
    testRunners: [...testRunners],
    buildTools: [...buildTools],
    missingDependencies: [...missingDependencies].sort(),
    evidence,
    questions
  });
}

export async function promptForStack(targetDir: string, repository = new ArtifactRepository(targetDir)): Promise<StackQuestionArtifact> {
  const id = await repository.allocateId("question");
  const title = "Select project stack";
  await repository.writeQuestion({
    frontmatter: {
      id,
      title,
      status: "unresolved",
      blocks: [],
      reason: "Automatic stack detection returned STACK_UNKNOWN.",
      answer: null,
      resolved_by: null
    },
    body: [
      "# Select project stack",
      "",
      `HyperFlow could not confidently detect the stack for ${resolve(targetDir)}.`,
      "",
      "Please answer:",
      "",
      "1. Primary language/runtime?",
      "2. Framework, if any?",
      "3. Preferred unit/integration test runner?",
      "4. Package manager or build tool?",
      ""
    ].join("\n")
  });

  return { id, path: join(resolve(targetDir), ".hyperflow", "questions", `${id}.md`), title };
}

async function detectPackageManager(root: string): Promise<string> {
  if (await exists(join(root, "pnpm-lock.yaml"))) return "pnpm";
  if (await exists(join(root, "yarn.lock"))) return "yarn";
  if (await exists(join(root, "bun.lockb"))) return "bun";
  return "npm";
}

function hasDependency(dependencies: Record<string, string | undefined>, name: string): boolean {
  return dependencies[name] !== undefined;
}

async function readOptional(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isFileNotFoundError(error)) return "";
    throw error;
  }
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", ".git", "dist", ".hyperflow", ".opencode"].includes(entry.name)) return [];
      return listFiles(path);
    }
    return [path];
  }));
  return nested.flat();
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true).catch((error: unknown) => {
    if (isFileNotFoundError(error)) return false;
    throw error;
  });
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function isIgnoredPath(path: string): boolean {
  return path.startsWith(".hyperflow") || path.startsWith(".opencode") || path.startsWith(".git");
}

export const hf_detect_stack = detectStack;
export const hf_prompt_for_stack = promptForStack;
