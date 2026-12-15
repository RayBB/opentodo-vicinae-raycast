#!/usr/bin/env node
// Run tests/e2e.ts against a real OpenTodo server.
//
//   OT_SERVER=https://todo.example.com OT_TOKEN=ot_... npm run test:e2e
//
// On macOS the token can come from the keychain instead of OT_TOKEN:
//   security add-generic-password -s opentodo-test -a claude -w "<token>"
// The token needs full access. The test creates a temporary project, tasks and
// labels with a random suffix and deletes them when it finishes.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

if (!process.env.OT_SERVER) {
  console.error("Set OT_SERVER to your OpenTodo address, e.g. OT_SERVER=https://todo.example.com");
  process.exit(1);
}
if (!process.env.OT_TOKEN && process.platform === "darwin") {
  try {
    process.env.OT_TOKEN = execFileSync(
      "security",
      ["find-generic-password", "-s", "opentodo-test", "-a", "claude", "-w"],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    ).trim();
  } catch {
    // Not in the keychain; reported below.
  }
}
if (!process.env.OT_TOKEN) {
  console.error("Set OT_TOKEN to a full-access OpenTodo API token (or store it in the keychain as opentodo-test).");
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), "opentodo-e2e-"));
const out = join(dir, "e2e.mjs");
try {
  await build({
    entryPoints: [join(root, "tests", "e2e.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: out,
    logLevel: "warning",
    plugins: [
      {
        // Swap the launcher API for a stub so the shared code runs in plain Node.
        name: "ui-stub",
        setup(b) {
          b.onResolve({ filter: /^\.\/ui$/ }, () => ({ path: join(root, "tests", "ui-stub.ts") }));
        },
      },
    ],
  });
  execFileSync(process.execPath, [out], { stdio: "inherit", env: process.env });
} catch {
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
