<!-- hyperflow-managed version=1 -->
---
name: prd-atomization
description: Guidelines for breaking down PRDs into atomic specifications
---

## PRD Atomization Rules

### Specifications Must Be:

1. **Independently Testable**
   - Can verify without other specs
   - Clear pass/fail criteria
   - No dependencies on unimplemented features

2. **Atomic**
   - One feature/behavior per spec
   - Can implement in single task
   - ~2-4 hours of work

3. **Complete**
   - All acceptance criteria listed
   - Edge cases identified
   - Happy path and error paths covered

4. **Traceable**
   - Source reference in frontmatter (prd.md#section)
   - Links to related questions/decisions
   - Unique ID (SPEC-XXXX)

### When to Create a Question:

Create Q-XXXX.md when:
- Requirements are ambiguous
- Technical approach unclear
- Scope not defined
- Blocking implementation

**Question format**:
- Clear question
- Why it matters (impact)
- What it blocks
- Possible answers

### When to Create a Decision:

Create DEC-XXXX.md when:
- Technology choice made
- Architecture decided
- Scope explicitly defined
- Tradeoff documented

**Decision format**:
- Context (what led to decision)
- Decision (what was chosen)
- Consequences (pros/cons)
- Related specs/questions

### Acceptance Criteria Standards:

Good criteria:
- Specific and measurable
- Testable with yes/no
- Cover edge cases
- Include error scenarios

Example:
```
Acceptance Criteria:
- [ ] User can enter email and password
- [ ] System validates email format
- [ ] System validates password strength (8+ chars, 1 number, 1 symbol)
- [ ] On valid input, user is created and logged in
- [ ] On invalid email, show "Invalid email format"
- [ ] On weak password, show password requirements
- [ ] Duplicate email shows "Email already exists"
```

### Common Mistakes to Avoid:

- **Vague specs**: "Should be fast" → "Responds in < 200ms"
- **Multiple features**: Split into separate specs
- **Missing edge cases**: Always consider errors
- **Implementation details**: Focus on behavior, not how
- **Untestable specs**: Ensure criteria can be verified

### Output Checklist:

- [ ] Every PRD section mapped to spec, question, or decision
- [ ] All specs have acceptance criteria
- [ ] Questions identify true blockers
- [ ] Decisions are explicit (not inferred)
- [ ] IDs follow sequential pattern
- [ ] Source references are accurate
- [ ] At least one spec created
