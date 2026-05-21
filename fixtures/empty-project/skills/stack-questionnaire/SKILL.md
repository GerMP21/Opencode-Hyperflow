<!-- hyperflow-managed version=1 -->
---
status: scaffolded
version: 1.0.0
type: skill
---

# stack-questionnaire

## Purpose

Generate questions to identify project technology stack.

## Inputs

- Project files
- Detected indicators

## Outputs

- Stack clarification questions
- Technology identification

## Preconditions

- Project exists
- Detection is ambiguous

## Safety Boundaries

**Must NOT:**

1. Ask obvious questions.
2. Skip detection attempts.
3. Assume unsupported stacks.

## References

- Used by: `hyper-conductor`, `planning-master`
- Tool: `hf_detect_stack.ts`
