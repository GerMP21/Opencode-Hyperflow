---
name: architecture-planner
description: Produces a minimal architecture covering modules, boundaries, interfaces, data flow, failure modes, and deployment
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill after specs are confirmed to define the smallest architecture that satisfies them without speculative structure.

## Required Sections

Every architecture artifact must include:

- **Modules**: responsibilities and the specs each serves.
- **Boundaries**: what is public, what is internal, and where trust changes.
- **Public interfaces**: signatures or contract references at each boundary.
- **Data flow**: inputs, transformations, stores, and outputs.
- **Failure modes**: how each module and integration fails and recovers.
- **Deployment assumptions**: runtime, environment, and operational constraints.

## Planning Rules

- Prefer the smallest structure that satisfies the specs; add a module only for a named responsibility.
- Map every module to at least one spec ID and every confirmed spec to a module or explicit gap.
- Name interfaces at boundaries; do not describe internal helpers as public API.
- Route contract-level interfaces through api-contract-designer and persistence through data-model-designer.
- Carry failure modes from edge-case-enumerator; do not restate them in weaker language.
- Record any consequential choice as a decision under `.hyperflow/decisions/DEC-*.md`.
- State deployment assumptions explicitly and mark unknown ones as questions.
- Do not include code, pseudocode, library selection, or file-by-file implementation.
- Do not introduce a layer, service, queue, or cache that no spec requires.

## Artifact Conventions

- File: `.hyperflow/architecture/ARCH-*.md`, written alongside the plan through `hf_write_plan`.
- Reference architecture IDs from the plan and from contracts.
- Superseding an architecture creates a new version; earlier versions stay intact.

## Quality Checklist

- Each section is present and non-empty.
- Every module has a responsibility, owner boundary, and spec mapping.
- Data flow accounts for persistence and external systems.
- Failure modes cover the enumerator's product-relevant cases.
- Unknown deployment facts appear as questions, not assumptions.
- A reviewer can see why each module exists and what it may depend on.
