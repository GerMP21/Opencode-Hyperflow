import { z } from "zod";

import { CURRENT_SCHEMA_VERSION, TestMapSchema, type TestMap } from "../core/schemas/index.js";
import type { ProjectConventions } from "./project-conventions.js";
import type { StackDetection } from "./stack-detection.js";

export const TestSelectionSchema = TestMapSchema.extend({
  recommendations: z.array(z.string().min(1))
}).strict();

export type TestSelection = z.infer<typeof TestSelectionSchema>;

export function selectTests(stack: StackDetection, conventions: ProjectConventions): TestSelection {
  const missing = new Set(stack.missingDependencies);
  const commands: Record<string, string> = {};
  const packageManager = stack.packageManager ?? (stack.languages.includes("TypeScript") || stack.languages.includes("JavaScript") ? "npm" : null);
  let language: string | null = stack.languages[0] ?? null;
  let framework: string | null = stack.testRunners[0] ?? null;
  let unit: string | null = null;
  let integration: string | null = null;
  let coverage: string | null = null;
  let lint: string | null = null;
  let typecheck: string | null = null;
  const recommendations: string[] = [];

  if (stack.languages.includes("TypeScript") || stack.languages.includes("JavaScript")) {
    language = stack.languages.includes("TypeScript") ? "TypeScript" : "JavaScript";
    const runner = stack.testRunners.includes("Jest") ? "Jest" : "Vitest";
    framework = runner;
    if (!stack.testRunners.includes(runner)) missing.add(runner === "Vitest" ? "vitest" : "jest");
    unit = `${packageManager} test`;
    integration = `${packageManager} test -- --runInBand`;
    coverage = runner === "Vitest" ? `${packageManager} test -- --coverage` : `${packageManager} test -- --coverage`;
    if (stack.buildTools.includes("ESLint")) lint = `${packageManager} run lint`;
    if (language === "TypeScript") typecheck = `${packageManager} run typecheck`;
    commands.build = stack.frameworks.includes("Vite") || stack.frameworks.includes("Next.js") ? `${packageManager} run build` : `${packageManager} test`;
    recommendations.push(`Use existing ${runner} conventions for ${conventions.testFilePatterns.join(", ") || "test files"}.`);
    if (!stack.frameworks.includes("Next.js")) missing.add("fast-check");
  } else if (stack.languages.includes("Python")) {
    language = "Python";
    framework = "pytest";
    unit = "pytest";
    integration = stack.frameworks.includes("FastAPI") ? "pytest tests/integration" : "pytest";
    coverage = "pytest --cov";
    missing.add("hypothesis");
    if (!stack.testRunners.includes("pytest")) missing.add("pytest");
    recommendations.push(stack.frameworks.includes("FastAPI") ? "Use pytest with httpx for FastAPI integration tests." : "Use pytest as the native Python baseline.");
  } else if (stack.languages.includes("Go")) {
    language = "Go";
    framework = "go test";
    unit = "go test ./...";
    integration = "go test ./...";
    coverage = "go test ./... -cover";
    recommendations.push("Use native go test before adding BDD or property dependencies.");
  } else if (stack.languages.includes("Rust")) {
    language = "Rust";
    framework = "cargo test";
    unit = "cargo test";
    integration = "cargo test --tests";
    coverage = "cargo llvm-cov";
    missing.add("cargo-llvm-cov");
    recommendations.push("Use cargo test and record proptest/cargo-fuzz as opt-in dependencies.");
  } else {
    recommendations.push("Stack is unknown; ask the user before choosing test dependencies.");
  }

  const testMap: TestMap = {
    version: CURRENT_SCHEMA_VERSION,
    language,
    framework,
    packageManager,
    unit,
    integration,
    bdd: bddCommand(language),
    property: propertyCommand(language),
    fuzz: fuzzCommand(language),
    coverage,
    lint,
    typecheck,
    browser: null,
    commands,
    missingDependencies: [...missing].sort()
  };

  return TestSelectionSchema.parse({ ...testMap, recommendations });
}

export const hf_select_tests = selectTests;

function bddCommand(language: string | null): string | null {
  if (language === "TypeScript" || language === "JavaScript") return "cucumber-js";
  if (language === "Python") return "behave";
  if (language === "Go") return "godog";
  if (language === "Rust") return "cargo test --test cucumber";
  return null;
}

function propertyCommand(language: string | null): string | null {
  if (language === "TypeScript" || language === "JavaScript") return "vitest --run property";
  if (language === "Python") return "pytest tests/property";
  if (language === "Go") return "go test ./... -run Fuzz";
  if (language === "Rust") return "cargo test proptest";
  return null;
}

function fuzzCommand(language: string | null): string | null {
  if (language === "Go") return "go test ./... -fuzz=Fuzz";
  if (language === "Rust") return "cargo fuzz run";
  return null;
}
