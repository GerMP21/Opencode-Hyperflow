#!/usr/bin/env node

/**
 * Refuses to publish when the pushed tag does not name the manifest version.
 *
 * Tagging is a human action; this check is what stops a mis-typed tag from
 * publishing a build under the wrong version.
 */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/** `refs/tags/v1.2.3` and `v1.2.3` both normalize to `1.2.3`. */
export function normalizeTag(tag) {
  return tag.trim().replace(/^refs\/tags\//, "").replace(/^v/, "");
}

/** True when the tag names exactly the manifest version. */
export function tagMatchesVersion(tag, version) {
  const candidate = normalizeTag(tag);
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(candidate)) return false;
  return candidate === version.trim();
}

async function main() {
  const tag = process.argv[2];
  if (tag === undefined) {
    process.stderr.write("Usage: node scripts/release-tag-check.mjs <tag>\n");
    process.exitCode = 2;
    return;
  }
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  if (!tagMatchesVersion(tag, manifest.version)) {
    process.stderr.write(`Tag ${tag} does not match manifest version ${manifest.version}.\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`Tag ${tag} matches manifest version ${manifest.version}.\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  void main();
}
