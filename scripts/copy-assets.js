import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Copy assets to dist
const srcAssets = join(__dirname, "..", "src", "assets");
const distAssets = join(__dirname, "..", "dist", "assets");

if (existsSync(srcAssets)) {
  mkdirSync(distAssets, { recursive: true });
  cpSync(srcAssets, distAssets, { recursive: true });
  console.log("✓ Assets copied to dist/");
} else {
  console.log("⚠ No assets directory found");
}
