import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    passWithNoTests: true,
    // Several suites spawn child processes (test runners, fuzz harnesses,
    // ablation compiles). Five seconds is too tight when the host is busy and
    // produces false failures; the assertions still fail a hung test.
    testTimeout: 20_000,
    hookTimeout: 20_000
  }
});
