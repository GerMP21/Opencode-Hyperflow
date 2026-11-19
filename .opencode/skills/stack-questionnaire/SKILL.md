<!-- hyperflow-managed version=1 -->
---
name: stack-questionnaire
description: Asks required stack questions when no project stack is detectable
---

## Purpose

Use this skill when repository inspection and provided requirements do not reveal the technology stack needed for planning or implementation.

## Required Questions

Ask for:

1. Primary language.
2. Backend framework.
3. Frontend framework.
4. Runtime.
5. Package manager.
6. Database.
7. API style.
8. Deployment target.
9. Testing preference.

## Question Rules

- Ask only questions needed to unblock stack selection.
- Group questions into one concise questionnaire.
- Provide common options when helpful.
- Allow "none", "not applicable", or "no preference" answers.
- Explain that answers become stack decisions for planning.
- Do not assume defaults for consequential choices when no evidence exists.

## Output Format

```text
Stack information is missing. Please answer:
1. Primary language:
2. Backend framework:
3. Frontend framework:
4. Runtime:
5. Package manager:
6. Database:
7. API style:
8. Deployment target:
9. Testing preference:
```

## Quality Checklist

- Questions are specific enough to drive planning.
- Optional areas are clearly marked when they may not apply.
- The questionnaire does not include dependency choices better handled by dependency-questionnaire.
