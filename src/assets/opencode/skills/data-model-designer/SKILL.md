---
name: data-model-designer
description: Defines entities, fields, indexes, constraints, and a reversible migration plan
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill when specs require persisted state and the plan needs a data model plus a migration and rollback path.

## Required Sections

- **Entities**: each stored concept and the specs it serves.
- **Fields**: name, type, nullability, default, and meaning.
- **Indexes**: columns or keys, order, uniqueness, and the query each supports.
- **Constraints**: primary keys, foreign keys, uniqueness, checks, and referential rules.
- **Migration notes**: ordered forward steps, data backfill, and compatibility window.
- **Rollback notes**: reverse steps, data loss, and irreversibility.

## Design Rules

- Derive entities and fields from specs and contracts; do not add speculative tables or columns.
- Give every entity a stable primary key and every relationship an explicit cardinality.
- Justify every index with a concrete query or constraint; remove indexes with no reader.
- Enforce invariants at the strongest available layer and state where each is enforced.
- Separate required from optional data and define defaults for existing rows.
- Use timestamps, identifiers, and money types consistently with existing conventions.
- Keep names aligned with API contract fields where the same concept crosses a boundary.
- State tenant, ownership, and retention rules when specs imply them.
- Do not include ORM code, migration scripts, or database-specific syntax unless the stack requires it.
- Raise a question when the store, ownership, or retention policy is undecided.

## Migration Rules

- Order steps so old and new code can run during the compatibility window.
- State whether the migration is reversible; if not, name the data that cannot be recovered.
- Cover backfill volume, locking risk, and downtime assumptions.
- Assign migration work to its own task with verification and rollback steps.

## Artifact Conventions

- File: `.hyperflow/architecture/DATA-*.md`, linked from the architecture and plan.
- Contracts: reference the matching entry under `.hyperflow/contracts/`.
- In a multi-repository workspace, attribute the model to the repository that owns the store.

## Quality Checklist

- Every entity maps to a spec and every field has a type and nullability.
- Every index has a stated query; every constraint has a stated invariant.
- Forward and rollback steps are both present and testable.
- Data loss and downtime are stated, not implied.
- The model does not exceed what the specs require.
