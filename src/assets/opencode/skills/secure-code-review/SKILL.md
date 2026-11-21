---
name: secure-code-review
description: Performs a read-only security review and records findings for the security gate
version: 1.0.0
status: v1.0-target
---

## Purpose

Use this skill when a change touches authentication, authorization, input handling, secrets, persistence, or external calls, and when the `securityReviewPasses` gate must be evaluated.

## Read-Only Rules

- Review code, configuration, and artifacts without modifying any project file.
- Do not fix, format, refactor, or comment out code during the review; report findings instead.
- Do not install dependencies, run migrations, or change configuration to test a hypothesis.
- Use `hf_security_audit` plus read and search access; treat every write path as out of scope.
- Record findings with file, line, evidence, impact, and a concrete remediation.
- Never downgrade or drop a finding to make the gate pass; the gate reflects the review, not the other way round.

## Review Areas

- Authentication: credential verification, session lifetime, reset flows, timing safety.
- Authorization: object-level and role checks on every protected path, default deny.
- Input validation: type, length, range, encoding, and allow-list enforcement at trust boundaries.
- Injection: SQL, shell, template, header, log, and path construction from untrusted input.
- Secrets: hardcoded credentials, committed keys, unsafe defaults, secret material in logs.
- Logging: sensitive values in logs, missing audit events for security decisions.
- File handling: traversal, symlinks, permissions, unsafe temp files, archive extraction.
- SSRF: user-controlled URLs, redirects, unvalidated destinations, metadata endpoints.
- Unsafe deserialization: untrusted formats, polymorphic loaders, object construction from input.
- Dependency risks: newly added packages, known-vulnerable versions, unreviewed transitive code.
- Crypto misuse: home-grown crypto, weak algorithms, reused nonces, missing integrity checks.

## Output

- Findings at `.hyperflow/verification/security-review.md`, each with severity, location, and remediation.
- A pass or fail recommendation justified by those findings, with residual risk named.

## Quality Checklist

- No project file was modified during the review.
- Every finding cites a location and the concrete exploit path or failure mode.
- Each finding has a disposition: fixed elsewhere, accepted, or blocking.
- The gate verdict follows from the findings and names any unaddressed one.
