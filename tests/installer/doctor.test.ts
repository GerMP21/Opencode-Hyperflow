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
import { runDoctor } from "../../src/installer/doctor.js";
import { installHyperflow } from "../../src/installer/install.js";

const tempRoots: string[] = [];

async function tempProject(name = "project"): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), `hyperflow-doctor-${name}-`));
	tempRoots.push(root);
	await writeFile(join(root, "package.json"), '{"name":"fixture"}\n', "utf8");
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
	it("reports a fully configured install as healthy with asset counts and commands", async () => {
		const root = await tempProject("healthy");
		await installHyperflow({ target: root });
		await mkdir(join(root, ".git"));
		await writeFile(
			join(root, ".hyperflow", "state.json"),
			`${JSON.stringify(
				{
					...createInitialState("fixture", "2026-01-01T00:00:00.000Z"),
					project: {
						...createInitialState("fixture", "2026-01-01T00:00:00.000Z")
							.project,
						root,
						stackStatus: "selected",
					},
				},
				null,
				2,
			)}\n`,
			"utf8",
		);
		await writeFile(
			join(root, ".hyperflow", "test-map.json"),
			`${JSON.stringify(
				{
					version: 1,
					language: "TypeScript",
					framework: "Vitest",
					packageManager: "npm",
					unit: "npm test",
					integration: null,
					bdd: null,
					property: null,
					fuzz: null,
					coverage: null,
					lint: "npm run lint",
					typecheck: "npm run typecheck",
					commands: { build: "npm run build" },
					missingDependencies: [],
				},
				null,
				2,
			)}\n`,
			"utf8",
		);

		const result = await runDoctor({ target: root, json: true });

		expect(result.ok).toBe(true);
		expect(result.repoRoot).toBe(root);
		expect(result.openCodeConfig).toBe(join(root, ".opencode"));
		expect(result.assetCounts).toEqual({
			agents: 16,
			commands: 21,
			skills: 34,
			tools: 37,
			plugins: 6,
		});
		expect(result.stackStatus).toBe("selected");
		expect(result.git.isRepo).toBe(true);
		expect(result.configuredCommands).toMatchObject({
			build: "npm run build",
			unit: "npm test",
			lint: "npm run lint",
			typecheck: "npm run typecheck",
		});
		expect(result.checks.every((check) => check.severity === "pass")).toBe(
			true,
		);
		expect(JSON.parse(JSON.stringify(result))).toMatchObject({
			command: "doctor",
			ok: true,
		});
	});

	it("detects corrupt state without modifying fixture files", async () => {
		const root = join(process.cwd(), "fixtures", "corrupt-hyperflow-state");
		const before = await snapshotFiles(root);

		const result = await runDoctor({ target: root, json: true });

		expect(result.ok).toBe(false);
		expect(result.corruptState).toBe(true);
		expect(result.checks.map((check) => check.code)).toContain(
			"STATE_SCHEMA_INVALID",
		);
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

	it("reports missing HyperFlow structure for an empty project", async () => {
		const root = join(process.cwd(), "fixtures", "empty-project");

		const result = await runDoctor({ target: root, json: true });

		expect(result.ok).toBe(false);
		expect(result.repoRoot).toBe(root);
		expect(result.assetCounts).toEqual({
			agents: 0,
			commands: 0,
			skills: 0,
			tools: 0,
			plugins: 0,
		});
		expect(result.checks.map((check) => check.code)).toEqual(
			expect.arrayContaining([
				"HYPERFLOW_DIRECTORY_PRESENT",
				"REQUIRED_ASSETS_MISSING",
				"OPTIONAL_ASSETS_MISSING",
				"PARTIAL_INSTALL_DETECTED",
			]),
		);
	});

	it("renders human-readable output with pass/warn/fail indicators", async () => {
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
		expect(output).toContain("✅");
		expect(output).toContain("⚠️");
		expect(output).toContain("❌");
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
	return Object.fromEntries(entries);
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
