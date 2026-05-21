<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# secure-code-review

## Purpose

Review code for security vulnerabilities.

## Inputs

- Source code
- Dependency manifest
- Configuration files

## Outputs

- Security findings
- Risk ratings
- Remediation guidance

## Preconditions

- Code is reviewable
- Security context is known

## Safety Boundaries

**Must NOT:**

1. Skip auth/authz checks.
2. Ignore injection risks.
3. Miss secret detection.

## References

- Used by: `security-auditor`
