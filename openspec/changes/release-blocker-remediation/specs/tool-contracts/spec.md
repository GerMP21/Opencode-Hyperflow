# Spec Delta

## ADDED Requirements

### Requirement: Project specification writes are phase-scoped

A tool that writes a project specification SHALL be permitted only in the PRD-ingestion and spec phases. It MUST refuse in planning, implementation, verification, and release phases, and the refusal MUST name the phase that owns specification changes.

#### Scenario: Late specification write refused

- **WHEN** the project specification writer is called while the project is in `IMPLEMENTING`
- **THEN** the call is refused, nothing is written, and the refusal names the specification phase

#### Scenario: Specification phase write allowed

- **WHEN** the writer is called while the project is in `SPEC_DRAFTED` or `PRD_ATOMIZED`
- **THEN** the specification is written

#### Scenario: Change-workflow specification is unaffected

- **WHEN** a bugfix or refactor command creates its change-scoped specification
- **THEN** it is not routed through the project specification writer and this restriction does not apply
