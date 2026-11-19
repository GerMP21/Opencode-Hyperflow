<!-- hyperflow-managed version=1 -->
---
description: Initialize HyperFlow in the current project directory
agent: hyper-conductor
---

Initialize HyperFlow workflow management in the current directory.

Steps:
1. Use hf_detect_stack to identify the project technology stack
2. Create .hyperflow/ directory structure
3. Initialize state.json with phase "INITIALIZED"
4. If stack is unknown, create a question asking for stack clarification
5. Report the detected stack and next steps

After initialization, the workflow state will be:
- Phase: INITIALIZED (or STACK_UNKNOWN if stack not detected)
- Stack: [detected technologies]

Next steps:
- If stack unknown: Run /hf-clarify to specify stack
- If stack known: Run /hf-load-prd to load a product requirements document
- Or run /hf-spec to write specifications directly
