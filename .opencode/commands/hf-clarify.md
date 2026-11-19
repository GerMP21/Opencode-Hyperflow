<!-- hyperflow-managed version=1 -->
---
description: Resolve open questions and ambiguities
agent: product-interviewer
---

Resolve open questions blocking the workflow through user clarification.

When to use:
- PRD has ambiguities (phase PRD_ATOMIZED with open questions)
- Specifications need clarification
- Technical decisions need user input
- Stack needs to be specified

Steps:
1. List all open questions from .hyperflow/questions/
2. For each question:
   - Present the question and why it matters
   - Explain what it blocks
   - Ask user for clarification
3. Use hf_resolve_question to convert answers to decisions:
   - Create DEC-XXXX.md with the decision
   - Update related specs
   - Mark question as resolved
4. Validate all blockers are resolved

After all questions are resolved, the workflow can proceed.

Next steps:
- If specs ready: Run /hf-plan
- If questions remain: Continue /hf-clarify
- If blocked: Address specific blockers
