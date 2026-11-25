---
description: Reset workflow state (soft or full)
agent: hyper-conductor
version: 1.0.0
status: released
---

Reset the HyperFlow workflow state.

Modes are selected by the first positional token:
- `soft`: Clear task status but keep specs and plans (default).
- `task`: Reset only task progress.
- `full`: Clear everything. Requires the explicit `--approve` flag; the word "full" in prose does not select it.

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
