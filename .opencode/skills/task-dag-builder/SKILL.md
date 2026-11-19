<!-- hyperflow-managed version=1 -->
---
name: task-dag-builder
description: Generates atomic dependency-aware task DAGs mapped to specs, acceptance criteria, and expected tests
---

## Purpose

Use this skill to turn approved specs and plans into an implementation task graph that supports safe sequencing, parallel work, and independent review.

## Task Requirements

Each task must be:

- **Small**: sized for one focused implementation step.
- **Testable**: has explicit expected tests or verification commands.
- **Independently reviewable**: can be reviewed without unrelated changes.
- **Dependency-aware**: lists prerequisite tasks and downstream tasks.
- **Mapped to atomic spec IDs**: references every relevant spec.
- **Mapped to acceptance criteria**: names the criteria it satisfies.
- **Mapped to expected tests**: identifies test files, test types, or commands expected to validate it.

## DAG Construction Rules

- Create a node for each independently deliverable unit of work.
- Add dependencies only when a task truly cannot start before another task completes.
- Prefer parallelizable tasks when dependencies are not required.
- Separate setup, behavior implementation, migration, integration, verification, and documentation when they can be reviewed independently.
- Keep cross-cutting tasks explicit; do not hide them inside unrelated feature tasks.
- Mark blockers when required specs, decisions, or dependencies are missing.

## Task Fields

Each task should include ID, title, objective, scope, out-of-scope, spec IDs, acceptance criteria IDs, dependencies, expected changed areas, expected tests, review notes, and done criteria.

## Quality Checklist

- No task contains multiple unrelated behaviors.
- Every approved spec is covered by at least one task or explicitly deferred.
- Every task has a verification path.
- The graph has no cycles.
- The next ready tasks are obvious.
