// The catalogue of single CRS codes against contracts/crs-catalog.csv, which
// contracts/tools/build-crs-catalog.mjs writes from PROJ's copy of the EPSG
// dataset (v13.102). Java reads the same file.

import assert from "node:assert/strict";
import test from "node:test";
import {
  SUPPORTED_CRS,
  SUPPORTED_CRS_CODES,
  getCrs,
  isSupportedCrs,
  normalizeEpsg,
} from "@omcoskun/convert-tools";
import { readCsv, unescapeCell } from "./support/vectors.mjs";

const HEADER = ["code", "name", "kind", "axes", "unit", "datum", "west", "south", "east", "north"];
const rows = readCsv(new URL("../../../contracts/crs-catalog.csv", import.meta.url), HEADER)
  .map((row) => Object.fromEntries(Object.entries(row).map(([key, cell]) => [key, unescapeCell(cell)])));
const hasCode = (code) => (error) => error.code === code;

test("getCrs describes every code as EPSG does", () => {
  assert.equal(rows.length, 126);
  for (const row of rows) {
    const expected = {
      code: row.code,
      name: row.name,
      kind: row.kind,
      axes: row.axes.split(" "),
      unit: row.unit,
      datum: row.datum,
      areaOfUse: { west: Number(row.west), south: Number(row.south), east: Number(row.east), north: Number(row.north) },
    };
    assert.deepEqual(getCrs(row.code), expected);
  }
});

test("SUPPORTED_CRS_CODES holds every single code, ascending by number", () => {
  assert.deepEqual([...SUPPORTED_CRS_CODES], rows.map((row) => row.code));
  assert.ok(Object.isFrozen(SUPPORTED_CRS_CODES));
  // SUPPORTED_CRS of 1.2.0 names the ranges of transformCrs and stays.
  assert.deepEqual([...SUPPORTED_CRS], [
    "EPSG:4326", "EPSG:3857", "EPSG:32601–EPSG:32660", "EPSG:32701–EPSG:32760", "EPSG:5041", "EPSG:5042",
  ]);
});

test("transformCrs takes every code but the two with three coordinates", () => {
  const refused = SUPPORTED_CRS_CODES.filter((code) => {
    try {
      return normalizeEpsg(code) !== code;
    } catch (error) {
      assert.equal(error.code, "UNSUPPORTED_CRS");
      return true;
    }
  });
  assert.deepEqual(refused, ["EPSG:4978", "EPSG:4979"]);
});

test("getCrs and isSupportedCrs take the spellings of normalizeEpsg", () => {
  for (const value of ["EPSG:4979", "epsg:4979", " 4979 ", 4979, "EPSG:04979"]) {
    assert.equal(isSupportedCrs(value), true, String(value));
    assert.equal(getCrs(value).code, "EPSG:4979");
    assert.equal(getCrs(value), getCrs("EPSG:4979"), "the same object every time");
  }
});

test("isSupportedCrs is false, never an error, for anything else", () => {
  const thrower = { toString() { throw new Error("no"); }, valueOf() { throw new Error("no"); } };
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const values = [
    undefined, null, "", " ", "WGS84", "EPSG:", "EPSG:4258", "EPSG:32600", "EPSG:32661", "EPSG:32700", "EPSG:32761",
    "EPSG:4326.0", "EPSG 4326", "4326,4979", "constructor", "__proto__", "EPSG:__proto__", 4326.5, -4326, NaN, Infinity, 1e300, 4326n,
    true, [4326], ["EPSG:4326"], { code: "EPSG:4326" }, new String("EPSG:4326"), Symbol("4326"), () => 4326,
    Object.create(null), thrower, proxy, SUPPORTED_CRS[2], "9".repeat(100000),
  ];
  values.forEach((value, index) => {
    assert.equal(isSupportedCrs(value), false, `value ${index}`);
    assert.throws(() => getCrs(value), hasCode("UNSUPPORTED_CRS"), `value ${index}`);
  });
  assert.equal(isSupportedCrs(), false);
});

test("the message for an unknown code names it as it was written", () => {
  const long = "9".repeat(30); // as a number 1e+30
  for (const digits of ["0436", long]) {
    for (const call of [getCrs, normalizeEpsg]) {
      assert.throws(() => call(`epsg:${digits}`), (error) => error.code === "UNSUPPORTED_CRS" && error.message.includes(`EPSG:${digits}`));
    }
  }
});

test("a description is frozen all the way down", () => {
  for (const code of SUPPORTED_CRS_CODES) {
    const crs = getCrs(code);
    assert.ok(Object.isFrozen(crs) && Object.isFrozen(crs.axes) && Object.isFrozen(crs.areaOfUse), code);
  }
});
