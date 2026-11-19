<!-- hyperflow-managed version=1 -->
---
description: Reset workflow state (soft or full)
agent: hyper-conductor
---

Reset the HyperFlow workflow state.

Modes:
- Soft reset: Clear task status but keep specs and plans
- Task reset: Reset only task progress
- Full reset: Clear everything (requires approval)

Steps:
1. Confirm reset scope with user
2. Backup current state (for full reset)
3. Reset specified components:
   - Task status → ready
   - State phase → appropriate starting point
   - Optionally: remove specs, plans, decisions
4. Report what was reset

Use cases:
- Start fresh implementation with same specs
- Clean up after failed experiment
- Reset after major architecture change

WARNING: Full reset removes all artifacts. Use with caution.

After reset, workflow returns to earlier phase (INITIALIZED or SPEC_CONFIRMED depending on scope).

Next steps:
- Re-plan: Run /hf-plan
- Or re-implement: Run /hf-tasks then /hf-loop
