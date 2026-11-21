---
name: api-contract-designer
description: Defines API contracts in the repository's native format for each system boundary
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill when a spec exposes a boundary between a client, service, module, or external system that needs an explicit, reviewable contract.

## Supported Formats

Use the format the repository already uses, in this order:

- OpenAPI.
- GraphQL schema.
- Protobuf.
- JSON schema.
- TypeScript interfaces.
- Python protocols.

## Contract Rules

- Write one contract per boundary, not per internal module.
- Choose the format from repo convention, declared stack, or the closest boundary technology; do not pick by preference.
- Define every input and output field with type, required or optional, nullability, and default.
- Define error shapes, status or error codes, and the conditions that produce them.
- Define authentication, authorization, versioning, pagination, and idempotency where the boundary carries them.
- State rate limits, size limits, and timeouts when the spec or architecture requires them.
- Link each operation to the spec IDs and architecture module it serves.
- Keep the contract implementation-neutral; no handlers, ORM types, or framework decorators.
- Keep field names and types consistent with the data model.
- Record breaking changes and their migration path; never silently change a shipped field.
- Raise a question when the boundary owner, format, or compatibility policy is unknown.

## Artifact Conventions

- Directory: `.hyperflow/contracts/`.
- Name the file by boundary and format, for example `.hyperflow/contracts/orders.openapi.yaml`.
- Reference the contract from `.hyperflow/architecture/ARCH-*.md` and the plan.
- Generate scaffolds with `hf_write_plan` when architecture and contracts are produced together.

## Quality Checklist

- Every boundary in the architecture has a contract or a recorded reason for none.
- Request, response, and error shapes are complete enough to implement against.
- Required, optional, and nullable fields are unambiguous.
- Compatibility and migration behaviour is stated.
- The contract contains no implementation detail.
