import {
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { writeDoctorText } from "../../src/cli/commands/doctor.js";
import { createInitialState } from "../../src/core/schemas/index.js";
import { hostContractFrom, runDoctor, PRD_DOCTOR_CHECKS } from "../../src/installer/doctor.js";
import { installHyperflow } from "../../src/installer/install.js";
import { provideResolvablePackage, removeResolvablePackage } from "../helpers/package-fixture.js";

const tempRoots: string[] = [];

async function tempProject(name = "project"): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), `hyperflow-doctor-${name}-`));
	tempRoots.push(root);
	await writeFile(join(root, "package.json"), '{"name":"fixture"}\n', "utf8");
	await provideResolvablePackage(root);
	return root;
}

async function installedProject(name: string, commands: { unit: string | null; lint: string | null }): Promise<string> {
	const root = await tempProject(name);
	await installHyperflow({ target: root });
	await mkdir(join(root, ".git"), { recursive: true });
	const initial = createInitialState("fixture", "2026-01-01T00:00:00.000Z");
	await writeFile(
		join(root, ".hyperflow", "state.json"),
		`${JSON.stringify({
			...initial,
			project: { ...initial.project, root, stackStatus: "detected", packageManager: "npm" },
		}, null, 2)}\n`,
		"utf8",
	);
	await writeFile(
		join(root, ".hyperflow", "test-map.json"),
		`${JSON.stringify({
			version: 1,
			language: "TypeScript",
			framework: "Vitest",
			packageManager: "npm",
			unit: commands.unit,
			integration: null,
			bdd: null,
			property: null,
			fuzz: null,
			coverage: null,
			lint: commands.lint,
			typecheck: null,
			commands: {},
			missingDependencies: [],
		}, null, 2)}\n`,
		"utf8",
	);
	return root;
}

afterEach(async () => {
	await Promise.all(
		tempRoots
			.splice(0)
			.map((root) => rm(root, { recursive: true, force: true })),
	);
});

describe("runDoctor", () => {
	it("reports a fully installed project as healthy with measured counts", async () => {
		const root = await installedProject("healthy", { unit: "node -e \"process.exit(0)\"", lint: "node -e \"process.exit(0)\"" });

		const result = await runDoctor({ target: root, json: true });

		expect(result.ok).toBe(true);
		expect(result.repoRoot).toBe(root);
		expect(result.openCodeConfig).toBe(join(root, "opencode.json"));
		expect(result.assetCounts).toEqual({
			agents: 16,
			commands: null,
			skills: null,
			tools: null,
			plugins: 1,
		});
		expect(result.plugin).toMatchObject({ id: "hyperflow", registered: true, registrationKey: "plugins" });
		expect(result.stackStatus).toBe("detected");
		expect(result.git.isRepo).toBe(true);
		expect(result.commandResults.test).toMatchObject({ configured: true, status: "passed", exitCode: 0 });
		expect(result.commandResults.lint).toMatchObject({ configured: true, status: "passed", exitCode: 0 });

		const codes = result.checks.map((check) => check.code);
		expect(codes).toEqual(expect.arrayContaining([
			"AGENTS_INSTALLED",
			"PLUGIN_REGISTERED",
			"PLUGIN_DIRECTORY_PRESENT",
			"PLUGIN_IDENTITY",
			"TEST_COMMAND_PASSED",
			"LINT_COMMAND_PASSED",
			"DOCTOR_CHECKS_IMPLEMENTED",
		]));
		expect(result.checks.some((check) => check.severity === "fail")).toBe(false);
		expect(PRD_DOCTOR_CHECKS).toHaveLength(18);
	});

	it("fails when an installed agent widens the edit posture", async () => {
		const root = await installedProject("posture", { unit: null, lint: null });
		const agentPath = join(root, ".opencode", "agents", "build-engineer.md");
		const content = await readFile(agentPath, "utf8");
		await writeFile(agentPath, content.replace(/^ {2}edit: ask$/m, "  edit: allow"), "utf8");

		const result = await runDoctor({ target: root, json: true });
		const posture = result.checks.find((check) => check.code === "AGENT_POSTURE_INVALID");

		expect(posture?.severity).toBe("fail");
		expect(posture?.message).toContain("edit");
		expect(result.ok).toBe(false);
	});

	it("checks the plugin shim's entry module and whether the package resolves from it", async () => {
		const root = await installedProject("shim", { unit: null, lint: null });

		const installed = await runDoctor({ target: root, json: true });
		const codes = installed.checks.map((check) => check.code);
		expect(codes).toContain("PLUGIN_DIRECTORY_PRESENT");
		expect(installed.checks.find((check) => check.code === "PLUGIN_PACKAGE_RESOLVED")?.severity).toBe("pass");

		// Without the dependency the host loads the entry into nothing: a failure.
		await removeResolvablePackage(root);
		const unresolved = await runDoctor({ target: root, json: true });
		const unresolvedCheck = unresolved.checks.find((check) => check.code === "PLUGIN_PACKAGE_UNRESOLVED");
		expect(unresolvedCheck?.severity).toBe("fail");
		expect(unresolvedCheck?.message).toContain("npm install --save-dev opencode-hyperflow");
		expect(unresolved.ok).toBe(false);

		await rm(join(root, ".opencode", "plugins", "hyperflow", "index.js"));
		const broken = await runDoctor({ target: root, json: true });
		expect(broken.checks.find((check) => check.code === "PLUGIN_DIRECTORY_MISSING")?.severity).toBe("fail");
	});

	it("reports the real number of installed agents rather than a floor", async () => {
		const root = await installedProject("measured", { unit: null, lint: null });
		const directory = join(root, ".opencode", "agents");
		const agents = (await readdir(directory)).sort();
		for (const agent of agents.slice(0, 5)) {
			await rm(join(directory, agent));
		}

		const result = await runDoctor({ target: root, json: true });

		expect(result.assetCounts.agents).toBe(11);
		const check = result.checks.find((entry) => entry.code === "AGENTS_INSTALLED");
		expect(check?.message).toContain("11 agent");
		expect(check?.details).toMatchObject({ measured: 11 });
		expect(result.checks.some((entry) => entry.code === "REQUIRED_ASSETS_MISSING")).toBe(true);
	});

	it("distinguishes a missing agent directory from an installed but empty one", async () => {
		const root = await installedProject("empty-agents", { unit: null, lint: null });

		await rm(join(root, ".opencode", "agents"), { recursive: true, force: true });
		const missing = await runDoctor({ target: root, json: true });
		expect(missing.assetCounts.agents).toBeNull();
		expect(missing.checks.map((check) => check.code)).toContain("AGENTS_DIRECTORY_MISSING");

		await mkdir(join(root, ".opencode", "agents"), { recursive: true });
		const empty = await runDoctor({ target: root, json: true });
		expect(empty.assetCounts.agents).toBe(0);
		expect(empty.checks.map((check) => check.code)).toContain("AGENTS_EMPTY");
	});

	it("fails when the plugin directory has no entry point, because the host cannot load it", async () => {
		const root = await installedProject("plugin-entry", { unit: null, lint: null });

		const healthy = await runDoctor({ target: root, json: true });
		expect(healthy.checks.map((check) => check.code)).toContain("PLUGIN_ENTRY_PRESENT");
		expect(healthy.ok).toBe(true);

		await rm(join(root, ".opencode", "plugins", "hyperflow", "index.js"), { force: true });
		const missing = await runDoctor({ target: root, json: true });
		const entry = missing.checks.find((check) => check.code === "PLUGIN_ENTRY_MISSING");
		expect(entry).toBeDefined();
		expect(entry?.severity).toBe("fail");
		expect(missing.ok).toBe(false);
	});

	it("fails when the plugin is not registered and reports duplicate registrations", async () => {
		const root = await installedProject("registration", { unit: null, lint: null });

		await rm(join(root, "opencode.json"));
		const missing = await runDoctor({ target: root, json: true });
		expect(missing.ok).toBe(false);
		expect(missing.plugin.registered).toBe(false);
		expect(missing.checks.map((check) => check.code)).toContain("PLUGIN_NOT_REGISTERED");

		await writeFile(
			join(root, "opencode.json"),
			`${JSON.stringify({
				plugin: ["opencode-hyperflow"],
				plugins: [".opencode/plugins/hyperflow", ".opencode/plugins/hyperflow"],
			}, null, 2)}\n`,
			"utf8",
		);
		const duplicate = await runDoctor({ target: root, json: true });
		const codes = duplicate.checks.map((check) => check.code);
		expect(codes).toContain("PLUGIN_REGISTRATION_DUPLICATE");
		expect(codes).toContain("PLUGIN_REGISTRATION_LEGACY_KEY_PRESENT");
	});

	it("recognises a legacy singular plugin registration", async () => {
		const root = await installedProject("legacy", { unit: null, lint: null });
		await writeFile(join(root, "opencode.json"), `${JSON.stringify({ plugin: ["opencode-hyperflow"] }, null, 2)}\n`, "utf8");

		const result = await runDoctor({ target: root, json: true });

		expect(result.plugin).toMatchObject({ registered: true, registrationKey: "plugin" });
		const codes = result.checks.map((check) => check.code);
		expect(codes).toContain("PLUGIN_REGISTERED");
		expect(codes).toContain("PLUGIN_REGISTRATION_LEGACY");
	});

	it("executes the configured lint command and reports its failure", async () => {
		const root = await installedProject("lint-fail", { unit: "node -e \"process.exit(0)\"", lint: "node -e \"process.exit(2)\"" });

		const result = await runDoctor({ target: root, json: true });

		expect(result.ok).toBe(false);
		expect(result.commandResults.lint).toMatchObject({ configured: true, status: "failed", exitCode: 2 });
		const check = result.checks.find((entry) => entry.code === "LINT_COMMAND_FAILED");
		expect(check?.severity).toBe("fail");
		expect(check?.message).toContain("exit 2");
	});

	it("executes the configured test command and reports its failure", async () => {
		const root = await installedProject("test-fail", { unit: "node -e \"process.exit(1)\"", lint: null });

		const result = await runDoctor({ target: root, json: true });

		expect(result.commandResults.test).toMatchObject({ configured: true, status: "failed", exitCode: 1 });
		expect(result.checks.map((check) => check.code)).toContain("TEST_COMMAND_FAILED");
	});

	it("reports setup-required when no test or lint command is configured", async () => {
		const root = await installedProject("unconfigured", { unit: null, lint: null });

		const result = await runDoctor({ target: root, json: true });

		expect(result.commandResults.test.status).toBe("not-configured");
		expect(result.commandResults.lint.status).toBe("not-configured");
		const codes = result.checks.map((check) => check.code);
		expect(codes).toContain("TEST_COMMAND_SETUP_REQUIRED");
		expect(codes).toContain("LINT_COMMAND_SETUP_REQUIRED");
		expect(result.checks.filter((check) => check.code.endsWith("_FAILED"))).toEqual([]);
	});

	it("writes nothing while inspecting a project", async () => {
		const root = await installedProject("read-only", { unit: "node -e \"process.exit(0)\"", lint: "node -e \"process.exit(0)\"" });
		const before = await snapshotFiles(root);

		await runDoctor({ target: root, json: true });

		await expect(snapshotFiles(root)).resolves.toEqual(before);
	});

	it("detects corrupt state without modifying fixture files", async () => {
		const root = join(process.cwd(), "fixtures", "corrupt-hyperflow-state");
		const before = await snapshotFiles(root);

		const result = await runDoctor({ target: root, json: true });

		expect(result.ok).toBe(false);
		expect(result.corruptState).toBe(true);
		expect(result.checks.map((check) => check.code)).toContain("STATE_SCHEMA_INVALID");
		await expect(snapshotFiles(root)).resolves.toEqual(before);
	});

	it("detects partial installs from recovery records and missing assets", async () => {
		const root = join(process.cwd(), "fixtures", "partial-install-project");

		const result = await runDoctor({ target: root, json: true });

		expect(result.ok).toBe(false);
		expect(result.partialInstall).toBe(true);
		expect(result.checks.map((check) => check.code)).toEqual(
			expect.arrayContaining([
				"INSTALL_RECOVERY_RUNNING",
				"REQUIRED_ASSETS_MISSING",
				"PARTIAL_INSTALL_DETECTED",
			]),
		);
	});

	it("reports missing structure and null counts for an empty project", async () => {
		const root = join(process.cwd(), "fixtures", "empty-project");

		const result = await runDoctor({ target: root, json: true });

		expect(result.ok).toBe(false);
		expect(result.repoRoot).toBe(root);
		expect(result.assetCounts).toEqual({
			agents: null,
			commands: null,
			skills: null,
			tools: null,
			plugins: null,
		});
		expect(result.checks.map((check) => check.code)).toEqual(
			expect.arrayContaining([
				"HYPERFLOW_DIRECTORY_MISSING",
				"AGENTS_DIRECTORY_MISSING",
				"PLUGIN_NOT_REGISTERED",
				"REQUIRED_ASSETS_MISSING",
				"PARTIAL_INSTALL_DETECTED",
			]),
		);
	});

	it("renders human-readable output with measured counts and pass/warn/fail indicators", async () => {
		const root = join(process.cwd(), "fixtures", "partial-install-project");
		const result = await runDoctor({ target: root });
		const writes: string[] = [];
		const originalWrite = process.stdout.write;
		process.stdout.write = ((chunk: string | Uint8Array) => {
			writes.push(String(chunk));
			return true;
		}) as typeof process.stdout.write;

		try {
			writeDoctorText(result);
		} finally {
			process.stdout.write = originalWrite;
		}

		const output = writes.join("");
		expect(output).toContain("HyperFlow doctor issues found");
		expect(output).toContain("not installed");
		expect(output).toContain("✅");
		expect(output).toContain("⚠️");
		expect(output).toContain("❌");
	});

	it("reports effective agent models and flags edited files", async () => {
		const root = await installedProject("models", { unit: null, lint: null });

		const before = await runDoctor({ target: root, executeCommands: false });
		const build = before.agentModels.find((entry) => entry.agent === "build-engineer");
		expect(build).toMatchObject({
			model: "opencode-go/deepseek-v4.1-flash#high",
			source: "preset",
			edited: false,
		});
		expect(before.agentModels).toHaveLength(16);

		const configPath = join(root, "opencode.json");
		const config = JSON.parse(await readFile(configPath, "utf8")) as { agents: Record<string, { model: string }> };
		config.agents["build-engineer"]!.model = "opencode-go/kimi-k3.1-pro";
		await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");

		const overridden = await runDoctor({ target: root, executeCommands: false });
		expect(overridden.agentModels.find((entry) => entry.agent === "build-engineer")).toMatchObject({
			model: "opencode-go/kimi-k3.1-pro",
			source: "override",
		});

		const agentPath = join(root, ".opencode", "agents", "build-engineer.md");
		await writeFile(agentPath, `${await readFile(agentPath, "utf8")}\nnote\n`, "utf8");

		const after = await runDoctor({ target: root, executeCommands: false });
		expect(after.agentModels.find((entry) => entry.agent === "build-engineer")?.edited).toBe(true);
		expect(after.checks).toContainEqual(expect.objectContaining({ code: "AGENT_MODEL_EDITED", severity: "warn" }));
	});
});

async function snapshotFiles(root: string): Promise<Record<string, string>> {
	const files = await listFiles(root);
	const entries = await Promise.all(
		files.map(
			async (path) =>
				[path.slice(root.length + 1), await readFile(path, "utf8")] as const,
		),
	);
	return Object.fromEntries(entries.sort(([left], [right]) => left.localeCompare(right)));
}

async function listFiles(directory: string): Promise<string[]> {
	const entries = await readdir(directory, { withFileTypes: true });
	const nested = await Promise.all(
		entries.map(async (entry) => {
			const path = join(directory, entry.name);
			return entry.isDirectory() ? listFiles(path) : [path];
		}),
	);
	return nested.flat();
}

describe("browser automation check", () => {
	it("reports a configured browser server without enabling it", async () => {
		const root = await installedProject("browser-server", { unit: null, lint: null });
		await writeFile(join(root, "package.json"), JSON.stringify({ name: "fixture", devDependencies: { "@playwright/test": "1.0.0" } }), "utf8");
		await writeFile(join(root, "opencode.json"), JSON.stringify({
			plugins: [".opencode/plugins/hyperflow"],
			mcp: { playwright: { type: "local", command: ["npx", "@playwright/mcp"] } }
		}), "utf8");

		const result = await runDoctor({ target: root, executeCommands: false });

		expect(result.checks.find((check) => check.code === "BROWSER_SERVER_AVAILABLE")).toBeDefined();
	});

	it("reports a missing server for a browser stack", async () => {
		const root = await installedProject("browser-missing", { unit: null, lint: null });
		await writeFile(join(root, "package.json"), JSON.stringify({ name: "fixture", devDependencies: { "@playwright/test": "1.0.0" } }), "utf8");

		const result = await runDoctor({ target: root, executeCommands: false });

		expect(result.checks.find((check) => check.code === "BROWSER_SERVER_ABSENT")).toBeDefined();
	});

	it("does not require browser automation when no stack is registered", async () => {
		const root = await installedProject("browser-absent", { unit: null, lint: null });

		const result = await runDoctor({ target: root, executeCommands: false });

		expect(result.checks.find((check) => check.code === "BROWSER_STACK_ABSENT")).toBeDefined();
	});
});

describe("host minor check", () => {
	it("passes when the declared range pins the audited minor", async () => {
		const root = await installedProject("host-audited", { unit: null, lint: null });

		const result = await runDoctor({ target: root, executeCommands: false });

		expect(result.checks.find((check) => check.code === "OPENCODE_HOST_SUPPORTED")).toBeDefined();
		expect(result.checks.find((check) => check.code === "OPENCODE_HOST_MINOR_MISMATCH")).toBeUndefined();
	});

	it("judges the packaged range and reports a differing project declaration as a detail", async () => {
		const root = await installedProject("host-newer", { unit: null, lint: null });
		await writeFile(join(root, "package.json"), JSON.stringify({ name: "fixture", dependencies: { "@opencode/plugin": "^2.4.0" } }), "utf8");

		const result = await runDoctor({ target: root, executeCommands: false });
		const supported = result.checks.find((check) => check.code === "OPENCODE_HOST_SUPPORTED");

		expect(supported).toBeDefined();
		expect(supported?.details).toMatchObject({ source: "opencode-hyperflow package", projectDeclaration: "^2.4.0" });
		expect(result.checks.find((check) => check.code === "OPENCODE_HOST_MINOR_MISMATCH")).toBeUndefined();
	});

	it("prefers the packaged range, falls back to the project, and reports a packaged mismatch", () => {
		expect(hostContractFrom("~2.3.2", "^2.4.0")).toMatchObject({
			contract: "~2.3.2",
			source: "opencode-hyperflow package",
			supported: true,
			minorMatch: true,
			projectDeclaration: "^2.4.0"
		});
		expect(hostContractFrom(undefined, "^2.4.0")).toMatchObject({ contract: "^2.4.0", source: "project package.json", minorMatch: false });
		expect(hostContractFrom("^2.4.0", undefined)).toMatchObject({ contract: "^2.4.0", source: "opencode-hyperflow package", minorMatch: false });
		expect(hostContractFrom(undefined, undefined)).toMatchObject({ contract: "unknown", supported: false, minorMatch: false });
	});
});
