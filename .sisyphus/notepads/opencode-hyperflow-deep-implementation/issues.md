`npm test` still reports unrelated failures in installer/spec tests after the Task fixture updates. These do not mention the Task schema change and were not modified.
Resolved: installer and doctor tests were stale against the current template inventory; updated expectations and fixed asset write paths.
