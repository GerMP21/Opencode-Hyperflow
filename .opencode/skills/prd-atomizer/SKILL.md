<!-- hyperflow-managed version=1 -->
---
name: prd-atomizer
description: Breaks complete PRD documents into atomic specs, questions, and decisions
---

## Purpose

Use this skill to decompose a complete PRD into traceable atomic artifacts that can drive planning, testing, and implementation.

## Required Output

Produce:

1. **Atomic spec candidates**: one candidate per independently testable product behavior or constraint.
2. **Atomic question candidates**: one candidate per blocking unknown.
3. **Atomic decision candidates**: one candidate per explicit product decision already present in the PRD.
4. **PRD source mapping**: links from each artifact to source section, heading, line, or quoted excerpt.
5. **Requirement IDs**: stable IDs for extracted requirements, preserving existing IDs when present.
6. **Traceability links**: relationships between specs, questions, decisions, goals, constraints, and acceptance criteria.

## Atomization Rules

- One atomic spec must cover one behavior, policy, constraint, or measurable outcome.
- Split compound requirements connected by "and", "or", multiple actors, multiple triggers, or unrelated outcomes.
- Preserve explicit non-goals and constraints as first-class artifacts or linked fields.
- Treat unresolved ambiguity as a question, not as an invented requirement.
- Treat stated choices as decisions only when the PRD makes the choice explicit.
- Do not add implementation plans, architecture, library choices, or code-level details.

## Candidate Fields

Each spec candidate should include title, source mapping, actor, trigger, expected behavior, acceptance criteria, edge cases, related decisions, related questions, and status.

Each question candidate should include the blocking unknown, why it blocks, affected specs, and possible answer options if useful.

Each decision candidate should include the decision, source, affected specs, and consequences.

## Quality Checklist

- Every PRD requirement maps to at least one artifact or is explicitly marked out of scope.
- Every artifact has source traceability.
- No candidate requires reading the full PRD to understand its purpose.
- Blocking uncertainty is visible before planning begins.
