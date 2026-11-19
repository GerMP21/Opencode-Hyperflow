import { describe, expect, it } from "vitest";

import {
	ApprovalRecordSchema,
	AuditEventSchema,
	createInitialState,
	DecisionFrontmatterSchema,
	DiagnosticSchema,
	jsonSchemaFor,
	MigrationRecordSchema,
	PlanFrontmatterSchema,
	QualityGatesSchema,
	QualityReportSchema,
	QuestionFrontmatterSchema,
	SpecFrontmatterSchema,
	StateSchema,
	TaskSchema,
	TasksFileSchema,
	TestMapSchema,
	validateFilenameId,
	WorkflowRunSchema,
	workflowPhases,
} from "../../src/core/schemas/index.js";
import {
	migrateState,
	registeredMigrations,
} from "../../src/core/schemas/migrations.js";
import {
	assertLegalPhaseTransition,
	isLegalPhaseTransition,
} from "../../src/core/schemas/transitions.js";
import { validateFrontmatterForWrite } from "../../src/core/schemas/validated-writes.js";

const now = "2026-01-01T00:00:00.000Z";

describe("schemas", () => {
	it("accepts the canonical state shape and all PRD phases", () => {
		const state = createInitialState("example-project", now);

		expect(StateSchema.parse(state)).toEqual(state);
		expect(workflowPhases).toEqual([
			"EMPTY",
			"INITIALIZED",
			"STACK_UNKNOWN",
			"STACK_SELECTED",
			"PRD_CAPTURED",
			"PRD_ATOMIZED",
			"SPEC_DRAFTED",
			"SPEC_BLOCKED",
			"SPEC_CONFIRMED",
			"PLAN_DRAFTED",
			"PLAN_REJECTED",
			"PLAN_CONFIRMED",
			"TASKS_READY",
			"TEST_STRATEGY_READY",
			"IMPLEMENTING",
			"IMPLEMENTED",
			"VERIFYING",
			"VERIFIED",
			"SHIP_READY",
			"HANDOFF_READY",
			"BLOCKED",
		]);
	});

	it("rejects the required invalid phase transition", () => {
		expect(isLegalPhaseTransition("STACK_UNKNOWN", "PLAN_DRAFTED")).toBe(false);
		expect(() =>
			assertLegalPhaseTransition("STACK_UNKNOWN", "PLAN_DRAFTED"),
		).toThrow("Illegal phase transition: STACK_UNKNOWN -> PLAN_DRAFTED");
	});

	it("rejects every PRD illegal transition", () => {
		expect(isLegalPhaseTransition("SPEC_DRAFTED", "IMPLEMENTING")).toBe(false);
		expect(isLegalPhaseTransition("PLAN_DRAFTED", "SHIP_READY")).toBe(false);
		expect(isLegalPhaseTransition("PLAN_REJECTED", "TASKS_READY")).toBe(false);
		expect(isLegalPhaseTransition("IMPLEMENTING", "SHIP_READY")).toBe(false);
		expect(isLegalPhaseTransition("BLOCKED", "SHIP_READY")).toBe(false);
	});

	it("validates frontmatter filename and ID alignment", () => {
		const spec = {
			id: "SPEC-0001",
			title: "Example spec",
			type: "feature",
			status: "draft",
			source: null,
			related_questions: [],
			related_decisions: [],
			acceptance_criteria: [],
			edge_cases: [],
		};

		expect(validateFilenameId("SPEC-0001.md", spec.id)).toBe(true);
		expect(validateFilenameId("SPEC-0002.md", spec.id)).toBe(false);
		expect(() =>
			validateFrontmatterForWrite(SpecFrontmatterSchema, "SPEC-0002.md", spec),
		).toThrow("Filename/id mismatch");
	});

	it("generates JSON Schema for every registered schema", () => {
		expect(jsonSchemaFor("state")).toMatchObject({ type: "object" });
		expect(jsonSchemaFor("qualityReport")).toMatchObject({ type: "object" });
		expect(jsonSchemaFor("diagnostic")).toMatchObject({ type: "object" });
	});

	it("validates artifact, gate, event, migration, and diagnostic schemas", () => {
		SpecFrontmatterSchema.parse({
			id: "SPEC-0001",
			title: "Spec",
			type: "feature",
			status: "draft",
			source: null,
			related_questions: ["Q-0001"],
			related_decisions: ["DEC-0001"],
			acceptance_criteria: ["Works"],
			edge_cases: [],
		});
		QuestionFrontmatterSchema.parse({
			id: "Q-0001",
			title: "Question",
			status: "unresolved",
			blocks: ["PLAN-0001"],
			reason: null,
			answer: null,
			resolved_by: null,
		});
		DecisionFrontmatterSchema.parse({
			id: "DEC-0001",
			title: "Decision",
			status: "accepted",
			context: null,
			decision: "Do it",
			consequences: [],
			related_specs: ["SPEC-0001"],
			resolved_questions: ["Q-0001"],
			supersedes: [],
		});
		PlanFrontmatterSchema.parse({
			id: "PLAN-0001",
			title: "Plan",
			status: "draft",
			version: 1,
			related_specs: ["SPEC-0001"],
			related_decisions: ["DEC-0001"],
			blocked_by: [],
			createdAt: now,
			updatedAt: now,
		});
		TaskSchema.parse({
			id: "TASK-0001",
			title: "Task",
			description: "Test task.",
			type: "implementation",
			priority: "medium",
			status: "pending",
			planId: "PLAN-0001",
			specIds: ["SPEC-0001"],
			decisionIds: [],
			dependencies: [],
			expectedTests: [],
			risk: "low",
			parallelizable: false,
			acceptanceCriteria: ["Task is valid."],
			filesLikelyTouched: ["src/task.ts"],
			related_specs: ["SPEC-0001"],
			related_decisions: [],
			depends_on: [],
			blocked_by: [],
			files: [],
			testRefs: [],
		});
		TasksFileSchema.parse({
			version: 1,
			tasks: [],
			blocked: [],
			completed: [],
		});
		TestMapSchema.parse({
			version: 1,
			language: null,
			framework: null,
			packageManager: null,
			unit: null,
			integration: null,
			bdd: null,
			property: null,
			fuzz: null,
			coverage: null,
			lint: null,
			typecheck: null,
			commands: {},
			missingDependencies: [],
		});
		QualityGatesSchema.parse({ version: 1, gates: [] });
		QualityReportSchema.parse({
			version: 1,
			overall: null,
			gates: [],
			failures: [],
			warnings: [],
			recommendations: [],
			logs: {},
			generatedAt: null,
		});
		ApprovalRecordSchema.parse({
			id: "approval-1",
			kind: "plan",
			status: "pending",
			requestedAt: now,
			resolvedAt: null,
			reason: null,
			relatedArtifacts: ["PLAN-0001"],
		});
		WorkflowRunSchema.parse({
			id: "RUN-schema-test",
			command: "hf-test",
			phaseBefore: "INITIALIZED",
			phaseAfter: "STACK_UNKNOWN",
			startedAt: now,
			finishedAt: null,
			status: "running",
			relatedArtifacts: [],
		});
		AuditEventSchema.parse({
			id: "AUD-schema-test",
			runId: "RUN-schema-test",
			event: "state.validated",
			phase: "INITIALIZED",
			occurredAt: now,
			actor: "system",
			details: {},
		});
		MigrationRecordSchema.parse({
			id: "MIG-0001",
			fromVersion: 1,
			toVersion: 1,
			name: "v1 identity migration",
			appliedAt: now,
			status: "applied",
			diagnostics: [],
		});
		DiagnosticSchema.parse({
			id: "DIAG-schema-test",
			severity: "error",
			code: "INVALID_STATE",
			message: "Invalid state",
			path: ".hyperflow/state.json",
			artifactId: null,
			createdAt: now,
		});
	});

	it("runs the v1 identity migration", () => {
		const state = createInitialState("example-project", now);
		const result = migrateState(state);

		expect(registeredMigrations()).toHaveLength(1);
		expect(result.recovered).toBe(false);
		expect(result.state).toEqual(state);
		expect(result.migrations[0]?.name).toBe("v1 identity migration");
	});

	it("scrubs stale legacy project keys before strict parsing", () => {
		const legacyState = {
			...createInitialState("example-project", now),
			project: {
				...createInitialState("example-project", now).project,
				testRunners: ["Vitest"],
				linters: ["eslint"],
				typecheck: "npm run typecheck",
			},
		};

		const result = migrateState(legacyState);

		expect(result.state.project).toMatchObject({
			name: "example-project",
			root: ".",
			languages: [],
			frameworks: [],
			packageManager: null,
			ci: null,
			stackStatus: "unknown",
		});
		expect(result.state.project).not.toHaveProperty("testRunners");
		expect(result.state.project).not.toHaveProperty("linters");
		expect(result.state.project).not.toHaveProperty("typecheck");
	});

	it("recovers an invalid state into BLOCKED with diagnostics when requested", () => {
		const result = migrateState(
			{ version: 1, phase: "NOT_A_PHASE" },
			{ recoverInvalid: true },
		);

		expect(result.recovered).toBe(true);
		expect(result.state.phase).toBe("BLOCKED");
		expect(result.diagnostics[0]?.code).toBe("INVALID_STATE");
	});
});
