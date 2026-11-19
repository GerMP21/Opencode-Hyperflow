<!-- hyperflow-managed version=1 -->
---
name: dependency-questionnaire
description: Asks dependency questions based on approved specs and detected stack
---

## Purpose

Use this skill after stack selection when specs imply external services, libraries, or infrastructure choices that are not yet decided.

## Common Dependency Questions

Ask about relevant choices such as:

- Authentication library.
- ORM/database client.
- Validation library.
- Queue/background job system.
- Payment provider.
- Email provider.
- Object storage.
- Observability tools.

## Question Rules

- Ask only dependency questions implied by specs, constraints, risks, or selected stack.
- Explain which spec, task, or plan section each question blocks.
- Offer known project conventions or existing dependencies as options when detected.
- Allow "use existing convention", "no preference", or "defer" when safe.
- Do not ask about dependencies unrelated to the current feature or plan.
- Record explicit answers as decisions.

## Output Format

For each question, include:

```text
Question:
Options:
Blocks:
Why it matters:
Default if user has no preference:
```

## Quality Checklist

- Every question maps to a spec, constraint, or implementation blocker.
- The questionnaire is not a generic dependency wish list.
- Existing repo dependencies are preferred over new choices when adequate.
