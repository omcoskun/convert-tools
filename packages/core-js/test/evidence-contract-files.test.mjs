// Guards the contract vectors themselves. The other tests trust the CSV files:
// a truncated file has fewer rows to fail, and a larger tolerance column makes
// every row pass. Java runs the same checks (EvidenceTest.java).

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { readVectors } from "./support/vectors.mjs";

const DIRECTORY = new URL("../../../contracts/test-vectors/", import.meta.url);
const REFRESH = "If the change is intended: node contracts/tools/update-manifest.mjs FILE (contracts/README.md)";

const vectorFiles = () =>
  readdirSync(DIRECTORY).filter((name) => name !== "manifest.json" && !name.startsWith("."));

test("every vector file is in manifest.json with its SHA-256 and row count", () => {
  const { files } = JSON.parse(readFileSync(new URL("manifest.json", DIRECTORY), "utf8"));
  assert.deepEqual(files.map((entry) => entry.name).sort(), vectorFiles().sort(), REFRESH);
  const failures = [];
  for (const { name, rows, sha256 } of files) {
    const bytes = readFileSync(new URL(name, DIRECTORY));
    const lines = bytes.toString("utf8").split("\n").filter((line) => line !== "").length;
    const count = name.endsWith(".csv") ? lines - 1 : lines;
    if (count !== rows) failures.push(`${name}: ${count} rows, manifest says ${rows}`);
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (digest !== sha256) failures.push(`${name}: SHA-256 ${digest}, manifest says ${sha256}`);
  }
  assert.deepEqual(failures, [], REFRESH);
});

test("the hold-out checks are switched on", () => {
  assert.equal(readFileSync(new URL("holdout.txt", DIRECTORY), "utf8").trim(), "enabled");
});

// The largest tolerance a row may carry. A row that needs more is a finding to
// explain, not a cap to raise. UTM and UPS: the largest error measured is
// 4.8 nm, while one wrong series coefficient moves points by 42 to 196 nm.
const STRICT = 1e-8; // metres; also for any file not listed here
const timesB = (factor) => (row) => factor * Number(row.b);
const CAPS = {
  // Web Mercator is computed by another formula in the reference (4 nm).
  "coordinate-projections.csv": () => STRICT,
  // Distance 7.5 nm, position 7.0 nm, azimuth as an offset of the end point
  // 9.2 nm; one wrong series coefficient moves the end point by up to 63 nm.
  "geodesic-direct-ellipsoids.csv": () => 1.5e-8,
  "geodesic-direct.csv": () => 1.5e-8,
  "geodesic-ellipsoids.csv": () => 1.5e-8,
  "geodesic-wgs84.csv": () => 1.5e-8,
  "triaxial-caustic.csv": timesB(1e-13),
  "triaxial-cut-locus.csv": timesB(1e-13),
  "triaxial-direct-accuracy.csv": timesB(5e-14),
  "triaxial-direct.csv": timesB(1e-10),
  "triaxial-inverse.csv": timesB(1e-10),
  "triaxial-shortest.csv": timesB(1e-13),
  "triaxial-umbilic-far.csv": timesB(5e-14),
  "ecef.csv": (row, column) => {
    if (column.endsWith("_degrees")) return 1e-11;
    // Beyond 1e9 m one ulp of the height is larger than 1e-8 m.
    const far = Math.hypot(Number(row.x), Number(row.y), Number(row.z)) > 1e9;
    return far ? 1.001e-15 * Math.abs(Number(row.expected_height)) : STRICT;
  },
};

test("no vector row carries a tolerance above its cap", () => {
  const failures = [];
  let checked = 0;
  for (const name of vectorFiles().filter((file) => file.endsWith(".csv"))) {
    const cap = CAPS[name] ?? (() => STRICT);
    for (const row of readVectors(name)) {
      for (const column of Object.keys(row).filter((key) => /tolerance/i.test(key))) {
        // Empty where the row does not measure that quantity.
        if (row[column] === "") continue;
        checked += 1;
        if (!(Number(row[column]) <= cap(row, column))) {
          failures.push(`${name} ${row.id}: ${column} ${row[column]} > ${cap(row, column)}`);
        }
      }
    }
  }
  assert.ok(checked > 20000, `only ${checked} tolerances found`);
  assert.equal(failures.length, 0, `${failures.length} tolerances:\n${failures.slice(0, 15).join("\n")}`);
});
