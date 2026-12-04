// NMEA 0183 position fields (contracts/test-vectors/nmea.csv): format rows
// come from GeographicLib's MINUTE component with the ':' removed; parse rows
// carry the exact decimal degrees. Also checks the accepted text forms, the
// documented refusals and the half-last-digit round-trip property.
import test from "node:test";
import assert from "node:assert/strict";
import {
  ConvertToolsError,
  formatDdm,
  formatNmea,
  fromNmea,
  parseNmea,
} from "@omcoskun/convert-tools";
import { readVectors } from "./support/vectors.mjs";

const HALF_LAST_DIGIT = 1e-12;

function closeTo(actual, expected, limit, message) {
  assert.ok(
    Math.abs(actual - expected) <= limit,
    `${message}: ${actual} vs ${expected} (${Math.abs(actual - expected)} > ${limit})`,
  );
}

test("NMEA text matches GeographicLib DMS::Encode minute output on every row", () => {
  const rows = readVectors("nmea.csv");
  assert.ok(rows.length > 5000, `${rows.length} rows`);
  const failures = [];
  for (const row of rows) {
    if (row.kind !== "format") continue;
    const text = formatNmea(Number(row.value), row.axis, Number(row.digits));
    if (text !== row.expected) {
      failures.push(`${row.id}: ${row.value} gives ${text}, GeographicLib ${row.expected}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} rows differ:\n${failures.slice(0, 20).join("\n")}`);
});

test("NMEA parse rows return the exact decimal degrees", () => {
  const rows = readVectors("nmea.csv");
  const failures = [];
  let parsed = 0;
  for (const row of rows) {
    if (row.kind !== "parse") continue;
    parsed += 1;
    const expected = Number(row.expected);
    const actual = parseNmea(row.value, row.axis);
    // Number("-0") keeps the sign; make sure the library does too.
    if (row.expected === "-0" && !Object.is(actual, -0)) {
      failures.push(`${row.id}: ${row.value} gives ${actual}, expected -0 with the sign bit`);
      continue;
    }
    if (!(Math.abs(actual - expected) <= HALF_LAST_DIGIT)) {
      failures.push(`${row.id}: ${row.value} gives ${actual}, expected ${row.expected}`);
    }
  }
  assert.ok(parsed > 2500, `${parsed} parse rows`);
  assert.equal(failures.length, 0, `${failures.length} rows differ:\n${failures.slice(0, 20).join("\n")}`);
});

test("NMEA accepts the comma-separated fields, spaces and any minute decimals", () => {
  const cases = [
    ["3956.0019N", "3956.0019,N"],
    ["3956.0019N", " 3956.0019 N "],
    ["3956.0019N", "3956.0019,N "],
    ["3956N", "3956.0N"],
    ["03251.5845E", "03251.5845,E"],
    ["0000.0000N", "0000.0000,n"],
    ["0059.999999999S", "0059.999999999, s"],
  ];
  for (const [plain, decorated] of cases) {
    const axis = /[EW]$/i.test(plain) ? "longitude" : "latitude";
    const expected = parseNmea(plain, axis);
    closeTo(parseNmea(decorated, axis), expected, HALF_LAST_DIGIT, decorated);
  }
  assert.equal(parseNmea("3956N", "latitude"), 39 + 56 / 60);
  assert.equal(parseNmea("0000N", "latitude"), 0);
  assert.equal(parseNmea("9000N", "latitude"), 90);
  assert.equal(parseNmea("18000E", "longitude"), 180);
});

test("NMEA refusals use the contract codes", () => {
  const cases = [
    ["", "latitude", "INVALID_ANGLE"],
    ["3956.0019", "latitude", "INVALID_ANGLE"],
    ["3956.0019E", "latitude", "INVALID_ANGLE"],
    ["03251.5845N", "longitude", "INVALID_ANGLE"],
    ["+3956.0019N", "latitude", "INVALID_ANGLE"],
    ["-3956.0019N", "latitude", "INVALID_ANGLE"],
    ["956.0019N", "latitude", "INVALID_ANGLE"],
    ["03956.0019N", "latitude", "INVALID_ANGLE"],
    ["3956.N", "latitude", "INVALID_ANGLE"],
    ["3960.0000N", "latitude", "INVALID_ANGLE"],
    ["3956.0019,", "latitude", "INVALID_ANGLE"],
    ["3956.0019,N,", "latitude", "INVALID_ANGLE"],
    ["9100.0000N", "latitude", "LATITUDE_OUT_OF_RANGE"],
    ["9000.0001N", "latitude", "LATITUDE_OUT_OF_RANGE"],
    ["3251.5845E", "longitude", "INVALID_ANGLE"],
    ["18100.0000E", "longitude", "LONGITUDE_OUT_OF_RANGE"],
  ];
  for (const [text, axis, code] of cases) {
    assert.throws(
      () => parseNmea(text, axis),
      (error) => error instanceof ConvertToolsError && error.code === code,
      `${JSON.stringify(text)} ${axis} should be ${code}`,
    );
  }
});

test("fromNmea returns the same point source as fromDdm", () => {
  const source = fromNmea("3956.0019N", "03251.5845E");
  assert.equal(source.sourceKind, "point");
  closeTo(source.latitude, 39.933365, HALF_LAST_DIGIT, "latitude");
  closeTo(source.longitude, 32.859741666666665, HALF_LAST_DIGIT, "longitude");
  assert.throws(
    () => fromNmea("3956.0019N", "18100.0000E"),
    (error) => error instanceof ConvertToolsError && error.code === "LONGITUDE_OUT_OF_RANGE",
  );
});

test("fromNmea keeps the sign of a S/W zero and formats it back", () => {
  const source = fromNmea("0000S", "00000W");
  assert.ok(Object.is(source.latitude, -0), `latitude ${source.latitude}`);
  assert.ok(Object.is(source.longitude, -0), `longitude ${source.longitude}`);
  assert.equal(formatNmea(source.latitude, "latitude", 4), "0000.0000S");
  assert.equal(formatNmea(source.longitude, "longitude", 4), "00000.0000W");
});

test("formatNmea carries the same digits as formatDdm", () => {
  for (const [value, axis] of [[39.933365, "latitude"], [32.859742, "longitude"], [-89.999999999999, "latitude"], [179.999999999999, "longitude"]]) {
    for (let digits = 0; digits <= 9; digits += 1) {
      const nmea = formatNmea(value, axis, digits);
      const ddm = formatDdm(value, axis, digits).replace("°", "").replace("'", "");
      assert.equal(nmea, ddm, `${value} ${axis} p${digits}`);
    }
  }
});

test("NMEA round trip is within half a last-digit unit for 10,000 seeded values", () => {
  let state = 0x5eedc0de;
  const draw = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let index = 0; index < 10000; index += 1) {
    const values = [
      ["latitude", -90 + 180 * draw()],
      ["longitude", -180 + 360 * draw()],
    ];
    for (const [axis, value] of values) {
      for (let digits = 0; digits <= 9; digits += 1) {
        const roundTrip = parseNmea(formatNmea(value, axis, digits), axis);
        const limit = 0.5 * 10 ** -digits / 60 + HALF_LAST_DIGIT;
        if (!(Math.abs(roundTrip - value) <= limit)) {
          assert.fail(`${axis} ${value} p${digits}: ${roundTrip} off by ${Math.abs(roundTrip - value)} > ${limit}`);
        }
      }
    }
  }
});
