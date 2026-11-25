import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

import { ArtifactRepository } from "../../core/artifacts/index.js";
import { loadWorkspace } from "../../core/workspace.js";
import type { TestMap } from "../../core/schemas/index.js";
import { checkPhaseTransition, requestPhaseTransition } from "../../core/workflow/command-transition.js";
import { hf_select_tests } from "../../tools/testing.js";
import { rootOf } from "./shared.js";

const packageJsonSchema = z.object({
  scripts: z.record(z.string(), z.string()).optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  peerDependencies: z.record(z.string(), z.string()).optional()
}).passthrough();

interface BrowserFramework {
  framework: string;
  dependency: string;
  configs: string[];
  scriptPattern: RegExp;
  defaultCommand: string;
}

/**
 * Browser end-to-end frameworks we can recognise without installing anything.
 * Order is the preference used when several are present.
 */
const browserFrameworks: readonly BrowserFramework[] = [
  {
    framework: "Playwright",
    dependency: "@playwright/test",
    configs: ["playwright.config.ts", "playwright.config.js", "playwright.config.mjs", "playwright.config.cjs"],
    scriptPattern: /playwright/i,
    defaultCommand: "npx playwright test"
  },
  {
    framework: "Cypress",
    dependency: "cypress",
    configs: ["cypress.config.ts", "cypress.config.js", "cypress.config.mjs", "cypress.config.cjs", "cypress.json"],
    scriptPattern: /cypress/i,
    defaultCommand: "npx cypress run"
  },
  {
    framework: "WebdriverIO",
    dependency: "webdriverio",
    configs: ["wdio.conf.ts", "wdio.conf.js", "wdio.conf.mjs", "wdio.conf.cjs"],
    scriptPattern: /wdio|webdriverio/i,
    defaultCommand: "npx wdio run wdio.conf.js"
  },
  {
    framework: "Puppeteer",
    dependency: "puppeteer",
    configs: ["puppeteer.config.ts", "puppeteer.config.js", "jest-puppeteer.config.js"],
    scriptPattern: /puppeteer/i,
    defaultCommand: "npm test"
  }
];

const genericE2eScript = /(^|:)(e2e|browser|acceptance)$|(^|:)(e2e|browser)[-:]/i;

export async function runTestmapCommand(options: { target: string; json?: boolean }) {
  const root = rootOf(options.target);
  const wanted = { command: "hf-testmap", targetPhase: "TEST_STRATEGY_READY" as const, operations: ["read", "edit-hyperflow"] };

  const preflight = await checkPhaseTransition(root, wanted);
  if (!preflight.ok) {
    return { ok: false, command: "hf-testmap" as const, blockers: preflight.blockers, kernel: { phaseAfter: preflight.phaseAfter, state: null } };
  }

  const tests = await hf_select_tests({ targetDir: root });
  const testMap = await withBrowserSlot(root, tests.testMap);
  const transition = await requestPhaseTransition(root, wanted, (state) => ({ state }));
  return {
    ok: transition.ok,
    command: "hf-testmap" as const,
    tests: { ...tests, testMap },
    blockers: transition.blockers,
    kernel: { phaseAfter: transition.phaseAfter, state: transition.state }
  };
}

/**
 * Records the browser end-to-end slot without ever installing a dependency.
 * Detection only reads package.json scripts/dependencies and config filenames.
 */
async function withBrowserSlot(root: string, testMap: TestMap): Promise<TestMap> {
  const packageJson = await readPackageJson(root);
  const dependencies = {
    ...packageJson?.dependencies,
    ...packageJson?.devDependencies,
    ...packageJson?.peerDependencies
  };
  const scripts = packageJson?.scripts ?? {};
  const detected = await detectBrowserFramework(root, dependencies, scripts);
  if (detected === null) {
    // No framework: record the dependency that would be needed, never install it.
    return writeTestMap(root, {
      ...testMap,
      browser: null,
      browserFramework: null,
      browserRepo: null,
      missingDependencies: sortedUnique([...testMap.missingDependencies, "@playwright/test"])
    });
  }

  const script = existingScript(scripts, detected);
  const command = script === null ? detected.defaultCommand : `${testMap.packageManager ?? "npm"} run ${script}`;
  const missing = dependencies[detected.dependency] === undefined
    ? sortedUnique([...testMap.missingDependencies, detected.dependency])
    : testMap.missingDependencies;
  const owner = await browserOwner(root, detected);
  return writeTestMap(root, {
    ...testMap,
    browser: command,
    browserFramework: detected.framework,
    browserRepo: owner,
    missingDependencies: missing
  });
}

/**
 * The registered secondary repository that declares the detected framework, if
 * any. A suite that belongs to a secondary repository must run there, not in
 * the primary root.
 */
async function browserOwner(root: string, framework: BrowserFramework): Promise<string | null> {
  const workspace = await loadWorkspace(root).catch(() => null);
  if (workspace === null || workspace.repositories.length < 2) return null;
  for (const repository of workspace.repositories) {
    if (repository.name === workspace.primary.name) continue;
    const packageJson = await readPackageJson(repository.absolutePath).catch(() => null);
    if (packageJson === null) continue;
    const dependencies = {
      ...packageJson.dependencies,
      ...packageJson.devDependencies,
      ...packageJson.peerDependencies
    };
    const scripts = packageJson.scripts ?? {};
    const declaresDependency = dependencies[framework.dependency] !== undefined;
    const declaresScript = Object.keys(scripts).some((name) => framework.scriptPattern.test(name) || framework.scriptPattern.test(scripts[name] ?? ""));
    if (declaresDependency || declaresScript) return repository.name;
  }
  return null;
}

async function writeTestMap(root: string, testMap: TestMap): Promise<TestMap> {
  const repository = new ArtifactRepository(root);
  return repository.writeTestMap(testMap);
}

async function readPackageJson(root: string): Promise<z.infer<typeof packageJsonSchema> | null> {
  const raw = await readFile(join(root, "package.json"), "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) return null;
    throw error;
  });
  if (raw === null) return null;
  try {
    return packageJsonSchema.parse(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

async function detectBrowserFramework(
  root: string,
  dependencies: Record<string, string | undefined>,
  scripts: Record<string, string>
): Promise<BrowserFramework | null> {
  for (const candidate of browserFrameworks) {
    const dependencyNames = candidate.dependency === "@playwright/test" ? ["@playwright/test", "playwright"] : [candidate.dependency, candidate.dependency === "webdriverio" ? "@wdio/cli" : candidate.dependency];
    if (dependencyNames.some((name) => dependencies[name] !== undefined)) return candidate;
    if (await anyExists(root, candidate.configs)) return candidate;
    if (Object.values(scripts).some((script) => candidate.scriptPattern.test(script))) return candidate;
  }
  return null;
}

function existingScript(scripts: Record<string, string>, framework: BrowserFramework): string | null {
  const matching = Object.keys(scripts)
    .filter((name) => genericE2eScript.test(name) || framework.scriptPattern.test(scripts[name] ?? ""))
    .sort();
  return matching[0] ?? null;
}

async function anyExists(root: string, names: readonly string[]): Promise<boolean> {
  for (const name of names) {
    const found = await stat(join(root, name)).then(() => true).catch((error: unknown) => {
      if (isFileNotFoundError(error)) return false;
      throw error;
    });
    if (found) return true;
  }
  return false;
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.trim() !== ""))].sort();
}

function isFileNotFoundError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
