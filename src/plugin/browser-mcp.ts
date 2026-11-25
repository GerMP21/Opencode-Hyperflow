import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Browser automation availability.
 *
 * HyperFlow does not bundle, download, or install a browser driver, and it does
 * not rewrite the user's MCP configuration. It only answers one question: when
 * the host exposes an MCP surface and the project has a browser stack, is a
 * browser automation server already configured and enabled? The decision is
 * pure so it can be tested without a host, and the adapter only reads.
 */

export interface McpServerView {
  readonly name: string;
  /** The host status object, for example `{ status: "connected" }` or `{ status: "disabled" }`. */
  readonly status?: { readonly status?: string };
}

export interface McpReader {
  list(input: { location: { directory: string } }): Promise<{ data: readonly McpServerView[] }>;
}

export interface BrowserAutomationStatus {
  /** The host exposes an MCP surface at all. */
  readonly supported: boolean;
  /** A configured browser server is enabled and the project has a browser stack. */
  readonly available: boolean;
  readonly server: string | null;
  readonly reason: string;
}

const BROWSER_SERVER = /playwright|puppeteer|browser|cypress|selenium|webdriver/i;
const BROWSER_DEPENDENCIES = ["@playwright/test", "playwright", "cypress", "@cypress/playwright", "puppeteer", "webdriverio"];

/** The configured server that looks like browser automation, if one exists. */
export function selectBrowserServer(
  servers: readonly McpServerView[],
  hasBrowserStack: boolean
): BrowserAutomationStatus {
  if (!hasBrowserStack) {
    return { supported: true, available: false, server: null, reason: "The project registers no browser stack." };
  }

  const match = servers.find((server) => BROWSER_SERVER.test(server.name));
  if (match === undefined) {
    return {
      supported: true,
      available: false,
      server: null,
      reason: "No browser automation server is configured; HyperFlow does not install one."
    };
  }

  const name = match.name;
  if (match.status?.status === "disabled") {
    return {
      supported: true,
      available: false,
      server: name,
      reason: `Browser server ${name} is configured but disabled; enable it in the host configuration.`
    };
  }
  return { supported: true, available: true, server: name, reason: `Browser automation is available through ${name}.` };
}

/** True when the test map records a browser suite or the package declares a framework. */
export async function hasBrowserStack(root: string): Promise<boolean> {
  const testMap = await readJson(join(root, ".hyperflow", "test-map.json"));
  if (testMap !== null) {
    const browser = testMap.browser;
    const framework = testMap.browserFramework;
    if ((typeof browser === "string" && browser !== "") || (typeof framework === "string" && framework !== "")) return true;
  }

  const packageJson = await readJson(join(root, "package.json"));
  if (packageJson === null) return false;
  for (const field of ["dependencies", "devDependencies", "peerDependencies"]) {
    const entries = packageJson[field];
    if (entries === null || typeof entries !== "object") continue;
    if (BROWSER_DEPENDENCIES.some((dependency) => dependency in (entries as Record<string, unknown>))) return true;
  }
  return false;
}

/** Reads the host's MCP surface, when it exposes one, and classifies availability. */
export async function detectBrowserAutomation(root: string, mcp: McpReader | null): Promise<BrowserAutomationStatus> {
  if (mcp === null) {
    return { supported: false, available: false, server: null, reason: "The host exposes no MCP surface." };
  }
  let servers: readonly McpServerView[];
  try {
    servers = (await mcp.list({ location: { directory: root } })).data;
  } catch {
    return { supported: true, available: false, server: null, reason: "The host MCP surface could not be read." };
  }
  return selectBrowserServer(servers, await hasBrowserStack(root));
}

async function readJson(path: string): Promise<Record<string, unknown> | null> {
  try {
    const value = JSON.parse(await readFile(path, "utf8")) as unknown;
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
