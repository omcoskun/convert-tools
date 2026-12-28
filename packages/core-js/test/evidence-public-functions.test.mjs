// Direct tests of public functions that no other test would miss if they
// broke. Java tests the same values where it has the function
// (EvidenceTest.java).

import assert from "node:assert/strict";
import test from "node:test";
import {
  SUPPORTED_CRS,
  convertToAll,
  convertUnits,
  fromDdm,
  getCategory,
  getUnit,
  normalizeEpsg,
  toRational,
  transformCrs,
} from "@omcoskun/convert-tools";
import {
  addRational,
  divideRational,
  normalizeRational,
  subtractRational,
} from "../src/exact/rational.js";
import { readVectors } from "./support/vectors.mjs";

const hasCode = (code) => (error) => error.code === code;

test("fromDdm keeps latitude, longitude and their signs apart", () => {
  const cases = [
    ["39°56.25'N", "032°51.75'E", 39.9375, 32.8625],
    ["39°56.25'S", "032°51.75'W", -39.9375, -32.8625],
    ["12°30'N", "170°15'W", 12.5, -170.25],
    ["-12 30.75", "170 15.375", -12.5125, 170.25625],
  ];
  for (const [latitudeText, longitudeText, latitude, longitude] of cases) {
    const source = fromDdm(latitudeText, longitudeText);
    assert.deepEqual([source.latitude, source.longitude], [latitude, longitude], latitudeText);
  }
  assert.throws(() => fromDdm("032°51.75'E", "39°56.25'N"), hasCode("INVALID_ANGLE"));
});

test("normalizeEpsg writes every accepted spelling as EPSG:code", () => {
  for (const value of ["EPSG:32636", "epsg:32636", " 32636 ", 32636]) {
    assert.equal(normalizeEpsg(value), "EPSG:32636");
  }
  for (const value of ["EPSG:4258", "EPSG:32600", "EPSG:32661", "EPSG:32761", "WGS84", ""]) {
    assert.throws(() => normalizeEpsg(value), hasCode("UNSUPPORTED_CRS"), value);
  }
  for (const range of SUPPORTED_CRS) {
    for (const code of range.split("–")) assert.equal(normalizeEpsg(code), code);
  }
});

test("transformCrs formats x and y with at most eight decimals", () => {
  const cases = [
    ["32.123456789", "-39.5", "32.12345679", "-39.5"],
    ["100", "10.10", "100", "10.1"],
    ["-0.000000014", "89.999999996", "-0.00000001", "90"],
  ];
  for (const [x, y, formattedX, formattedY] of cases) {
    const result = transformCrs("EPSG:4326", "EPSG:4326", x, y);
    assert.deepEqual([result.formattedX, result.formattedY], [formattedX, formattedY]);
  }
  for (const row of readVectors("coordinate-projections.csv")) {
    const result = transformCrs("EPSG:4326", row.target_crs, row.longitude, row.latitude);
    for (const [text, value] of [[result.formattedX, result.x], [result.formattedY, result.y]]) {
      assert.match(text, /^-?\d+(\.\d{0,7}[1-9])?$/, row.id);
      // Half a unit of the eighth decimal, and the ulp of a 20,000 km value.
      assert.ok(Math.abs(Number(text) - value) <= 5e-9 + 3.8e-9, `${row.id}: ${text} for ${value}`);
    }
  }
});

// Exact fractions and 18-decimal text worked out from the unit definitions
// (1 NM = 1852 m, 1 ft = 0.3048 m, 1 US survey foot = 1200/3937 m, 6400 NATO
// mils = 360 degrees) with a separate rational type.
const TO_ALL = {
  "nautical-mile": ["1.5", "length", [
    ["millimetre", "2778000", "2778000", "1"],
    ["centimetre", "277800", "277800", "1"],
    ["metre", "2778", "2778", "1"],
    ["kilometre", "2.778", "1389", "500"],
    ["inch", "109370.078740157480314961", "13890000", "127"],
    ["foot", "9114.173228346456692913", "1157500", "127"],
    ["yard", "3038.057742782152230971", "1157500", "381"],
    ["mile", "1.726169172035313768", "57875", "33528"],
    ["us-survey-foot", "9114.155", "1822831", "200"],
    ["fathom", "1519.028871391076115486", "578750", "381"],
    ["data-mile", "1.519028871391076115", "2315", "1524"],
  ]],
  foot: ["1", "length", [
    ["millimetre", "304.8", "1524", "5"],
    ["centimetre", "30.48", "762", "25"],
    ["metre", "0.3048", "381", "1250"],
    ["kilometre", "0.0003048", "381", "1250000"],
    ["inch", "12", "12", "1"],
    ["yard", "0.333333333333333333", "1", "3"],
    ["mile", "0.000189393939393939", "1", "5280"],
    ["nautical-mile", "0.000164578833693305", "381", "2315000"],
    ["us-survey-foot", "0.999998", "499999", "500000"],
    ["fathom", "0.166666666666666667", "1", "6"],
    ["data-mile", "0.000166666666666667", "1", "6000"],
  ]],
  degree: ["90", "angle", [
    ["arcminute", "5400", "5400", "1"],
    ["arcsecond", "324000", "324000", "1"],
    ["nato-mil", "1600", "1600", "1"],
    ["gon", "100", "100", "1"],
    ["turn", "0.25", "1", "4"],
  ]],
  "nato-mil": ["1", "angle", [
    ["degree", "0.05625", "9", "160"],
    ["arcminute", "3.375", "27", "8"],
    ["arcsecond", "202.5", "405", "2"],
    ["gon", "0.0625", "1", "16"],
    ["turn", "0.00015625", "1", "6400"],
  ]],
};

test("convertToAll converts to every other unit of the category", () => {
  for (const [from, [input, category, expected]] of Object.entries(TO_ALL)) {
    assert.deepEqual(
      convertToAll(input, category, from).map((unit) =>
        [unit.id, unit.value, unit.exactValue.numerator, unit.exactValue.denominator]),
      expected,
    );
  }
  assert.equal(convertToAll("1", "length", "foot", 3).find((unit) => unit.id === "yard").value, "0.333");
  assert.throws(() => convertToAll("1", "mass", "metre"), hasCode("UNKNOWN_UNIT_CATEGORY"));
  // A category id that no text can hold used to end in a TypeError.
  for (const id of [Symbol("length"), Object.create(null), null, ["length"]]) {
    assert.throws(() => convertToAll("1", id, "metre"), hasCode("UNKNOWN_UNIT_CATEGORY"));
    assert.throws(() => convertUnits("1", id, "metre", "foot"), hasCode("UNKNOWN_UNIT_CATEGORY"));
  }
  assert.throws(() => convertToAll("1", "length", "parsec"), hasCode("UNKNOWN_UNIT"));
});

test("getCategory and getUnit find a unit and its exact scale", () => {
  const foot = getUnit(getCategory("length"), "foot");
  assert.equal(foot.id, "foot");
  assert.deepEqual([foot.scale.n, foot.scale.d], [381n, 1250n]);
  assert.ok(!getUnit(getCategory("length"), "parsec"));
  assert.ok(!getCategory("mass"));
});

test("rational subtraction is exact and is not addition", () => {
  const half = normalizeRational(1n, 2n);
  const third = normalizeRational(1n, 3n);
  const parts = ({ n, d }) => [n, d];
  assert.deepEqual(parts(subtractRational(half, third)), [1n, 6n]);
  assert.deepEqual(parts(subtractRational(third, half)), [-1n, 6n]);
  assert.deepEqual(parts(subtractRational(half, half)), [0n, 1n]);
  assert.deepEqual(parts(addRational(half, third)), [5n, 6n]);
});

test("a zero denominator fails with DIVISION_BY_ZERO", () => {
  const zero = normalizeRational(0n);
  assert.throws(() => toRational(["1", "0"]), hasCode("DIVISION_BY_ZERO"));
  assert.throws(() => normalizeRational(1n, 0n), hasCode("DIVISION_BY_ZERO"));
  assert.throws(() => divideRational(normalizeRational(1n), zero), hasCode("DIVISION_BY_ZERO"));
});
