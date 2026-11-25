import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { InitModule } from "./modules.js";
import type { ReleaseContext } from "./types.js";

export const GREEN_GUARD = "import { total } from './src/cart.js';\nif (total([1, 2, 3]) !== 6) throw new Error('cart total is wrong');\n";

export const BROKEN_CART_MODULE = `def total(items):
    """Return the sum of the item prices."""
    return len(items)
`;

export const WORKING_CART_MODULE = `def total(items):
    """Return the sum of the item prices."""
    total_value = 0
    for item in items:
        total_value = total_value + item
    return total_value
`;

/** A pytest file that loads the module by path, so any file name works. */
export function pythonTest(modulePath: string): string {
  return `import importlib.util
from pathlib import Path

MODULE = Path(__file__).resolve().parents[1] / "${modulePath}"
spec = importlib.util.spec_from_file_location("cart_module", MODULE)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def test_total_sums_the_items():
    assert module.total([1, 2, 3]) == 6
`;
}

/** The fuzz harness receives the recorded case as a file and runs the target. */
export function pythonHarness(modulePath: string): string {
  return `import importlib.util
import sys
from pathlib import Path

MODULE = Path(__file__).resolve().parent / "${modulePath}"
spec = importlib.util.spec_from_file_location("cart_module", MODULE)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

raw = Path(sys.argv[1]).read_text()
try:
    value = float(raw.strip())
except ValueError:
    sys.exit(0)
if module.total([value, 0.0]) != value:
    sys.exit(1)
`;
}

export function pythonFiles(name: string): Record<string, string> {
  return {
    "pyproject.toml": `[project]\nname = "${name}"\nversion = "1.0.0"\ndependencies = ["pytest"]\n`,
    // The project already runs on GitHub Actions. The release qualification
    // never invents a provider: it is detected from the project.
    ".github/workflows/ci.yml": "name: existing\n",
    "docs/prd.md":
      "# Checkout Reliability\n\n## Goal\nProvide a reliable checkout workflow for cart totals.\n\n## Requirements\n- Calculate totals deterministically.\n- Return actionable errors for invalid input.\n\n## Acceptance Criteria\n- Unit tests cover totals.\n- CI runs lint, typecheck, and tests.\n"
  };
}

export function mvpFiles(name: string): Record<string, string> {
  return {
    "package.json": JSON.stringify(
      {
        name,
        version: "1.0.0",
        type: "module",
        scripts: {
          test: "node test-guard.mjs",
          lint: "node -e \"process.exit(0)\"",
          typecheck: "node -e \"process.exit(0)\"",
          coverage: "node -e \"process.exit(0)\""
        },
        devDependencies: { vitest: "^1.0.0", typescript: "^5.0.0", eslint: "^9.0.0" }
      },
      null,
      2
    ),
    "src/cart.js": "export function total(items) { return items.reduce((sum, item) => sum + item, 0); }\n",
    "test-guard.mjs": GREEN_GUARD,
    "fuzz-harness.mjs":
      "import { readFileSync } from 'node:fs';\nimport { total } from './src/cart.js';\nconst value = Number(readFileSync(process.argv[2], 'utf8'));\nconst result = total([value, 0]);\nif (!Number.isNaN(value) && result !== value) process.exit(1);\n",
    "docs/prd.md":
      "# Checkout Reliability\n\n## Goal\nProvide a reliable checkout workflow for cart totals.\n\n## Requirements\n- Calculate totals deterministically.\n- Return actionable errors for invalid input.\n\n## Acceptance Criteria\n- Unit tests cover totals.\n- CI runs lint, typecheck, and tests.\n"
  };
}

export async function configurePythonCommands(target: string): Promise<void> {
  const path = join(target, ".hyperflow", "test-map.json");
  const map = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
  map.lint = "python3 -c \"pass\"";
  map.typecheck = "python3 -c \"pass\"";
  await writeFile(path, `${JSON.stringify(map, null, 2)}\n`, "utf8");
}

export async function writeProjectFile(target: string, relative: string, content: string): Promise<void> {
  const path = join(target, relative);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, "utf8");
}

export async function initFixture(ctx: ReleaseContext, target: string): Promise<void> {
  const init = await ctx.load<InitModule>("workflows/commands/init.js");
  const result = await init.runInitCommand({ target, json: true });
  ctx.assert(result.ok, `init failed for ${target}.`);
}