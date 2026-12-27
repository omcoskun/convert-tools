#!/usr/bin/env node
// Refreshes the manifest.json entry (row count and SHA-256) of vector files
// that were changed or added by hand or by another tool. It needs no reference
// tool and does not judge the content: look at the diff of the file first.
//
// Usage: node contracts/tools/update-manifest.mjs FILE... [--source "TEXT"]
//   FILE      name in contracts/test-vectors, or a path to it
//   --source  where the expected values come from; required for a new file

import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { updateManifest } from "./lib/manifest.mjs";

const VECTOR_DIR = fileURLToPath(new URL("../test-vectors/", import.meta.url));

try {
  const { values, positionals } = parseArgs({
    options: { source: { type: "string" } },
    allowPositionals: true,
  });
  if (positionals.length === 0) throw new Error('Usage: update-manifest.mjs FILE... [--source "TEXT"]');
  const names = positionals.map((file) => path.basename(file));
  for (const { name, rows, sha256 } of updateManifest(VECTOR_DIR, names, values.source)) {
    console.log(`${name}: ${rows} rows, ${sha256}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
