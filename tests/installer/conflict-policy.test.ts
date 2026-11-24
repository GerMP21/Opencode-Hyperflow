import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { decideFileConflict } from "../../src/installer/conflict-policy.js";
import { digestManagedContent, withManagedMarker } from "../../src/installer/template-renderer.js";

const tempRoots: string[] = [];

async function target(content: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "hyperflow-conflict-"));
  tempRoots.push(root);
  const path = join(root, "agent.md");
  await writeFile(path, content, "utf8");
  return path;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const body = "---\nname: example\n---\n\nBody\n";
const desired = withManagedMarker(body, "agents/example.md");

describe("conflict policy", () => {
  it("treats an unmanaged file as a user file", async () => {
    const path = await target("# user file\n");
    const decision = await decideFileConflict({ path, desiredContent: desired, desiredVersion: 2 });

    expect(decision).toMatchObject({ action: "conflict", reason: "user-file" });
  });

  it("overwrites a v1 managed file that cannot carry a digest", async () => {
    const path = await target("<!-- hyperflow-managed version=1 -->\n# old\n");
    const decision = await decideFileConflict({ path, desiredContent: desired, desiredVersion: 2 });

    expect(decision).toMatchObject({ action: "overwrite", reason: "managed-older" });
  });

  it("recognises an intact managed file as identical", async () => {
    const path = await target(desired);
    const decision = await decideFileConflict({ path, desiredContent: desired, desiredVersion: 2 });

    expect(decision).toMatchObject({ action: "skip", reason: "identical" });
  });

  it("preserves an edited managed file", async () => {
    const path = await target(`${desired}\nextra\n`);
    const decision = await decideFileConflict({ path, desiredContent: desired, desiredVersion: 2 });

    expect(decision).toMatchObject({ action: "edited", reason: "edited-managed" });
  });

  it("adopts an edited managed file when forced", async () => {
    const path = await target(`${desired}\nextra\n`);
    const decision = await decideFileConflict({ path, desiredContent: desired, desiredVersion: 2, force: true });

    expect(decision).toMatchObject({ action: "overwrite", reason: "forced-edited-file" });
  });

  it("skips a managed file newer than the installer", async () => {
    const futureBody = "# future\n";
    const path = await target(`<!-- hyperflow-managed version=3 hash=${digestManagedContent(futureBody)} -->\n${futureBody}`);
    const decision = await decideFileConflict({ path, desiredContent: desired, desiredVersion: 2 });

    expect(decision).toMatchObject({ action: "skip", reason: "managed-newer" });
  });
});
