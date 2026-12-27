import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { updateManifest } from "../lib/manifest.mjs";

function withDirectory(run) {
  const directory = mkdtempSync(path.join(tmpdir(), "convert-tools-manifest-"));
  try {
    writeFileSync(path.join(directory, "b.csv"), "id,value\nx,1\n");
    writeFileSync(path.join(directory, "manifest.json"), JSON.stringify({
      seed: "0x1",
      files: [{ name: "b.csv", rows: 9, sha256: "0", source: "tool b", selection: "every row" }],
      skipped: { "b.csv": 2 },
    }));
    run(directory, () => JSON.parse(readFileSync(path.join(directory, "manifest.json"), "utf8")));
  } finally {
    rmSync(directory, { recursive: true });
  }
}

test("a changed file gets new rows and hash and keeps its other fields", () => {
  withDirectory((directory, manifest) => {
    updateManifest(directory, ["b.csv"]);
    const { seed, skipped, files } = manifest();
    assert.equal(seed, "0x1");
    assert.deepEqual(skipped, { "b.csv": 2 });
    assert.deepEqual(files, [{
      name: "b.csv",
      rows: 1,
      sha256: "f2e9291cd48d649c861ced06a2545e8937f0f7d0aaeeea23b68b5946c6471b5f",
      source: "tool b",
      selection: "every row",
    }]);
  });
});

test("a new file needs a source and is added in name order", () => {
  withDirectory((directory, manifest) => {
    writeFileSync(path.join(directory, "a.txt"), "on\n");
    assert.throws(() => updateManifest(directory, ["a.txt"]), /--source/);
    assert.deepEqual(manifest().files.map((entry) => entry.name), ["b.csv"]);
    updateManifest(directory, ["a.txt"], "a switch");
    const [first, second] = manifest().files;
    assert.deepEqual([first.name, first.rows, first.source], ["a.txt", 1, "a switch"]);
    assert.equal(second.name, "b.csv");
  });
});

test("a file that does not exist is refused and nothing is written", () => {
  withDirectory((directory, manifest) => {
    const before = manifest();
    assert.throws(() => updateManifest(directory, ["b.csv", "missing.csv"], "x"), /missing\.csv/);
    assert.deepEqual(manifest(), before);
  });
});
