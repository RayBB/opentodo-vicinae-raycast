#!/usr/bin/env node
// Write a self-contained copy of the extension for one launcher's store:
//   node scripts/export.mjs vicinae   ->  build/vicinae/
//   node scripts/export.mjs raycast   ->  build/raycast/
// Both stores take an extension as one folder in their own repository, so the
// export holds everything that folder needs and nothing from this repo's tooling.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const target = process.argv[2];
if (!["vicinae", "raycast"].includes(target)) {
  console.error("usage: node scripts/export.mjs <vicinae|raycast>");
  process.exit(1);
}

const out = join(root, "build", target);
// Start clean, but keep installed packages so a re-export doesn't need a new npm install.
mkdirSync(out, { recursive: true });
for (const entry of readdirSync(out)) {
  if (entry !== "node_modules") rmSync(join(out, entry), { recursive: true, force: true });
}

for (const item of ["src", "assets", "README.md", "LICENSE", "tsconfig.json", ".prettierrc"]) {
  cpSync(join(root, item), join(out, item), { recursive: true });
}

const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

if (target === "vicinae") {
  cpSync(join(root, "package-lock.json"), join(out, "package-lock.json"));
  for (const key of Object.keys(manifest.scripts))
    if (key.startsWith("export") || key.startsWith("test") || key === "format") delete manifest.scripts[key];
} else {
  const dir = join(root, "targets", "raycast");
  const { $comment, ...overrides } = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  Object.assign(manifest, overrides);
  cpSync(join(dir, "ui.ts"), join(out, "src", "ui.ts"));
  for (const extra of ["CHANGELOG.md", "eslint.config.mjs", "package-lock.json"]) {
    if (existsSync(join(dir, extra))) cpSync(join(dir, extra), join(out, extra));
  }
  if (existsSync(join(dir, "metadata"))) cpSync(join(dir, "metadata"), join(out, "metadata"), { recursive: true });
}

writeFileSync(join(out, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`Exported ${target} extension to ${out}`);
