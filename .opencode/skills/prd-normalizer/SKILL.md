<!-- hyperflow-managed version=1 -->
---
name: prd-normalizer
description: Converts raw user intent into structured product requirements
---

## Purpose

Use this skill to turn informal product intent, feature requests, notes, or partial PRDs into a structured product requirements summary.

## Required Output

Produce these sections every time:

1. **Problem**: The user or business problem being solved.
2. **Users**: Primary and secondary actors, roles, or systems.
3. **Goals**: Outcomes users or the business need to achieve.
4. **Functional requirements**: Observable product behaviors.
5. **Non-functional requirements**: Performance, reliability, accessibility, security, privacy, compliance, usability, maintainability, and operational expectations.
6. **Constraints**: Product, business, legal, technical, timeline, compatibility, or integration limits.
7. **Non-goals**: Explicitly excluded scope.
8. **Assumptions**: Facts treated as true but not yet proven.

## Instructions

- Preserve the user's intent and terminology where possible.
- Separate facts from assumptions.
- Convert vague wants into concrete product outcomes.
- Mark missing but important information as an assumption or a follow-up question; do not silently invent facts.
- Do not include implementation details unless the user explicitly provided them as constraints.
- Keep requirements testable and observable.

## Quality Checklist

- Every functional requirement describes behavior a user or external system can observe.
- Non-goals are explicit enough to prevent scope creep.
- Constraints are not mixed with preferences.
- Assumptions are safe to revisit later.
- The normalized PRD can be handed to an atomizer without needing conversation history.
