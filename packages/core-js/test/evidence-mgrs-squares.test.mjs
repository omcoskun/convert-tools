// Every 100 km square the MGRS lettering allows, in every zone and band:
// which ones the core accepts and where it puts them, against GeoConvert
// (mgrs-squares.csv; contracts/README.md explains the columns). The band
// exceptions at rows 70, 71, 79 and 80 decide a few hundred of them.
// Java runs the same check (EvidenceTest.java).

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { decodeMgrs } from "@omcoskun/convert-tools/geodesy";
import { readVectors } from "./support/vectors.mjs";

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const REFUSALS = ["INVALID_MGRS", "MGRS_SQUARE_NOT_IN_BAND"];

/** "CODE ZONE HEMISPHERE EASTING NORTHING" of the centre, or null if refused. */
function describe(code) {
  try {
    const cell = decodeMgrs(code, true);
    return `${code} ${cell.zone} ${cell.north ? "N" : "S"} ${cell.easting} ${cell.northing}\n`;
  } catch (error) {
    if (!REFUSALS.includes(error.code)) throw error;
    return null;
  }
}

test("all 192,772 MGRS 100 km squares are accepted, placed or refused as by GeoConvert", () => {
  const total = { candidates: 0, accepted: 0 };
  const failures = [];
  for (const row of readVectors("mgrs-squares.csv")) {
    const zones = Number(row.zones);
    const columnSets = row.columns.split("|");
    const accepted = [];
    let candidates = 0;
    for (let zone = Math.min(1, zones); zone <= zones; zone += 1) {
      const prefix = zone === 0 ? "" : String(zone).padStart(2, "0");
      for (const column of columnSets[zone === 0 ? 0 : (zone - 1) % 3]) {
        for (const rowLetter of row.rows) {
          candidates += 1;
          const line = describe(`${prefix}${row.band}${column}${rowLetter}`);
          if (line !== null) accepted.push(line);
        }
      }
    }
    total.candidates += candidates;
    total.accepted += accepted.length;
    const digest = createHash("sha256").update(accepted.join("")).digest("hex");
    if (candidates !== Number(row.candidates) || accepted.length !== Number(row.accepted)) {
      failures.push(`band ${row.band}: ${accepted.length} of ${candidates} accepted, expected ${row.accepted} of ${row.candidates}`);
    } else if (digest !== row.accepted_sha256) {
      failures.push(`band ${row.band}: other squares or other positions than GeoConvert -u -p 0`);
    }
  }
  assert.deepEqual(failures, []);
  assert.deepEqual(total, { candidates: 192772, accepted: 98692 });
});

test("UPS bands refuse the column and row letters they do not use", () => {
  const accepted = [];
  let refused = 0;
  for (const row of readVectors("mgrs-squares.csv").filter((band) => band.zones === "0")) {
    for (const column of LETTERS) {
      for (const rowLetter of LETTERS) {
        if (row.columns.includes(column) && row.rows.includes(rowLetter)) continue;
        const line = describe(row.band + column + rowLetter);
        if (line === null) refused += 1;
        else accepted.push(line);
      }
    }
  }
  assert.deepEqual(accepted, []);
  assert.equal(refused, 4 * 24 * 24 - 772);
});
