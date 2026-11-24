# Spike 0.3 — AST ablation through the TypeScript compiler API

**Result: GO.** One function body was abated structurally in a fixture repository, and the test failed for a behavioural reason, not a compilation error.

## What was run

- Fixture: `fixtures/ablation-auth-project` (`src/auth.js` exports `canAccess(user)`; `tests/auth.test.js` asserts admin → true, guest → false).
- The fixture was copied into a temporary directory inside this repository, so `createRequire(<fixture>/package.json)` resolves TypeScript through the fixture's own `node_modules` chain, as it would for a real target project. A compiler found only through global folders (`NODE_PATH`, `~/.node_modules`) is not accepted; the run then falls back to patch mode and says so.
- Calls: `planAblationMutation({ target: "auth.canAccess", targetFile: "src/auth.js" })`, then `hf_run_ablation` on the same target, both from the built package (`dist/tools/index.js`), Node v22.23.5.
- The mutant was checked twice by the compiler API before the tests ran: the source and the patched source are both passed through `transpileModule` with diagnostics, and any syntax error aborts the AST path (`mutant-parse-error`).

## Observed

| Field | Value |
|---|---|
| Plan | ok, function `canAccess` located |
| Mode recorded | `ast` |
| Mutation kind | `throw-error` |
| Mutated body | `function canAccess(user) { throw new Error("hyperflow ablation: canAccess disabled"); }` |
| Test exit code | 1 |
| Failure | `Error: hyperflow ablation: canAccess disabled`, thrown when the test calls the function. No `SyntaxError` in the output. |
| Ablation status | `sensitive` (tests failed as expected) |
| Source restored | yes, byte-identical to the original |

## Conclusion

The compiler-API path produces a mutant that parses and runs, so a failing test is evidence that the tests exercise the function's behaviour. No new dependency was needed (D-J). The same scenario is asserted on every run by `tests/tools/ablation-ast.test.ts` ("replaces a function body structurally and fails tests for behavioural reasons").
