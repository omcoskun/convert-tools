// Angles whose last displayed digit is an exact tie: GeographicLib writes the
// even digit (display-ties.csv). Random angles never land on one, so
// display-formats.csv does not notice another rounding rule. Java runs the
// same check (EvidenceTest.java).

import assert from "node:assert/strict";
import test from "node:test";
import { formatDdm, formatDms, formatNmea } from "@omcoskun/convert-tools/geodesy";
import { readVectors } from "./support/vectors.mjs";

test("DMS, DDM and NMEA text round exact ties to even, as GeographicLib does", () => {
  const rows = readVectors("display-ties.csv");
  const failures = [];
  for (const row of rows) {
    const value = Number(row.value);
    const digits = Number(row.digits);
    const format = row.format === "dms" ? formatDms : formatDdm;
    // 39°07'01.9"N -> 39:07:01.9N, GeographicLib's separator.
    const text = format(value, row.axis, digits)
      .replace("°", ":")
      .replace("'", row.format === "dms" ? ":" : "")
      .replace('"', "");
    if (text !== row.expected) failures.push(`${row.id}: ${row.value} gives ${text}, not ${row.expected}`);
    if (row.format !== "ddm") continue;
    const nmea = formatNmea(value, row.axis, digits);
    if (nmea !== row.expected.replace(":", "")) {
      failures.push(`${row.id}: NMEA ${nmea}, not ${row.expected.replace(":", "")}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} of ${rows.length}:\n${failures.slice(0, 15).join("\n")}`);
});
