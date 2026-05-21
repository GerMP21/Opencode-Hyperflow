import { join } from "node:path";
export const releaseCheckConfig = {
    evidencePath: join(".sisyphus", "evidence", "task-21-release-check.txt"),
    fixtureRoot: join("fixtures", "release-check"),
    requiredSections: [
        "Foundation",
        "MVP",
        "v0.2",
        "v0.3",
        "v1.0 optional",
        "Skipped gates",
        "Duration"
    ],
    stackMatrix: [
        {
            name: "Node TypeScript Vitest",
            directory: "typescript-vite-vitest",
            files: {
                "package.json": JSON.stringify({
                    name: "release-node-typescript",
                    version: "1.0.0",
                    scripts: { test: "vitest run", lint: "eslint .", typecheck: "tsc --noEmit" },
                    devDependencies: { typescript: "^5.0.0", vitest: "^1.0.0", eslint: "^9.0.0", vite: "^5.0.0" }
                }, null, 2),
                "src/sum.ts": "export function sum(a: number, b: number): number { return a + b; }\n",
                "src/sum.test.ts": "import { sum } from './sum';\nif (sum(1, 2) !== 3) throw new Error('sum failed');\n"
            },
            expectedLanguages: ["TypeScript"],
            expectedTestRunners: ["Vitest"]
        },
        {
            name: "Python pytest",
            directory: "python-pytest",
            files: {
                "pyproject.toml": "[project]\nname = \"release-python\"\nversion = \"1.0.0\"\ndependencies = [\"pytest\"]\n",
                "test_app.py": "def test_truth():\n    assert True\n"
            },
            expectedLanguages: ["Python"],
            expectedTestRunners: ["pytest"]
        },
        {
            name: "Go module",
            directory: "go-module",
            files: {
                "go.mod": "module example.com/release\n\ngo 1.22\n",
                "main_test.go": "package main\n\nimport \"testing\"\n\nfunc TestTruth(t *testing.T) {}\n"
            },
            expectedLanguages: ["Go"],
            expectedTestRunners: ["go test"]
        },
        {
            name: "Rust cargo",
            directory: "rust-cargo",
            files: {
                "Cargo.toml": "[package]\nname = \"release-rust\"\nversion = \"0.1.0\"\nedition = \"2021\"\n",
                "src/lib.rs": "pub fn ok() -> bool { true }\n"
            },
            expectedLanguages: ["Rust"],
            expectedTestRunners: ["cargo test"]
        },
        {
            name: "Empty project",
            directory: "empty-project-stack",
            files: {},
            expectedLanguages: [],
            expectedTestRunners: []
        }
    ]
};
