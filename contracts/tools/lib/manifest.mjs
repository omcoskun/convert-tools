// contracts/test-vectors/manifest.json records the row count, the SHA-256 and
// the source of every vector file. Both test suites compare the files with it.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Rows (without a CSV header) and SHA-256 of one file, as the tests count them. */
export function measureVectorFile(directory, name) {
  const bytes = readFileSync(path.join(directory, name));
  const lines = bytes.toString("utf8").split("\n").filter((line) => line !== "").length;
  return {
    rows: name.endsWith(".csv") ? lines - 1 : lines,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

export function readManifest(directory) {
  return JSON.parse(readFileSync(path.join(directory, "manifest.json"), "utf8"));
}

export function writeManifest(directory, manifest) {
  manifest.files.sort((a, b) => a.name.localeCompare(b.name));
  writeFileSync(path.join(directory, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
}

/**
 * Records the current content of the named files. A file that is new to the
 * manifest needs `source`: where its expected values come from.
 */
export function updateManifest(directory, names, source) {
  const manifest = readManifest(directory);
  const updated = names.map((name) => {
    if (!existsSync(path.join(directory, name))) throw new Error(`${name} is not in ${directory}`);
    let entry = manifest.files.find((file) => file.name === name);
    if (!entry) {
      if (!source) throw new Error(`${name} is new: say where its values come from with --source "..."`);
      entry = { name };
      manifest.files.push(entry);
    }
    Object.assign(entry, measureVectorFile(directory, name), source ? { source } : {});
    return entry;
  });
  writeManifest(directory, manifest);
  return updated;
}
