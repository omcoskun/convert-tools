// What a text or an argument means. Wrongly read input is the largest error a
// conversion can make, so the rules are written out in contracts/*.csv and
// both languages must read every row alike.

import assert from "node:assert/strict";
import test from "node:test";
import * as library from "@omcoskun/convert-tools";
import * as geodesy from "@omcoskun/convert-tools/geodesy";
import { readCsv, readVectors, unescapeCell } from "./support/vectors.mjs";

const {
  ConvertToolsError,
  convertLength,
  coordinateResults,
  decodeGars,
  decodeGeoref,
  decodeMgrs,
  ecefToGeodetic,
  encodeMgrsFromUtmUps,
  formatRational,
  fromDecimalDegrees,
  fromDms,
  fromGars,
  fromGeoref,
  fromMgrs,
  fromUtmBand,
  fromUtmText,
  fromUtmUps,
  geodeticToEcef,
  normalizeEpsg,
  parseNmea,
  transformCrs,
  utmUpsInverse,
} = library;

const CONTRACTS = new URL("../../../contracts/", import.meta.url);

function codeOf(run) {
  try {
    return { value: run() };
  } catch (error) {
    assert.ok(error instanceof ConvertToolsError, `${error?.constructor?.name}: ${error?.message}`);
    return { code: error.code };
  }
}

const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} != ${expected}`);

test("angle texts are read as contracts/angle-cases.csv says", () => {
  const rows = readCsv(new URL("angle-cases.csv", CONTRACTS), ["text", "axis", "expected", "geographiclib"]);
  assert.equal(rows.length, 188);
  const failures = [];
  for (const row of rows) {
    const text = unescapeCell(row.text);
    const latitude = row.axis === "latitude";
    const { value, code } = codeOf(() => (latitude ? fromDms(text, "0") : fromDms("0", text)));
    const actual = code ?? value[row.axis];
    const good = /^[A-Z_]+$/.test(row.expected)
      ? actual === row.expected
      : typeof actual === "number" &&
        Math.abs(actual - Number(row.expected)) <= 1e-12 &&
        Object.is(Math.sign(actual), Math.sign(Number(row.expected)));
    if (!good) failures.push(`${row.text} (${row.axis}): ${actual} != ${row.expected}`);
  }
  assert.deepEqual(failures, []);
});

test("accepted inputs give the values in contracts/input-cases.csv", () => {
  const operations = {
    "decimal-degrees": ({ a, b }) => fromDecimalDegrees(a, b),
    "utm-ups": ({ a, b, c, d }) => fromUtmUps(a, b, c, d),
    "utm-text": ({ a }) => fromUtmText(a),
    "utm-band": ({ a, b, c, d }) => fromUtmBand(a, b, c, d),
    mgrs: ({ a }) => fromMgrs(a),
    crs: ({ a, b, c, d }) => {
      const { x, y } = transformCrs(a, b, c, d);
      return { latitude: x, longitude: y };
    },
    length: ({ a, b, c }) => ({ latitude: Number(convertLength(a, b, c).value), longitude: 0 }),
  };
  const rows = readCsv(new URL("input-cases.csv", CONTRACTS), ["id", "operation", "a", "b", "c", "d", "first", "second"]);
  assert.equal(rows.length, 57);
  for (const row of rows) {
    const cells = Object.fromEntries(Object.entries(row).map(([key, cell]) => [key, unescapeCell(cell)]));
    const point = operations[row.operation](cells);
    near(point.latitude, Number(row.first), 1e-12, `${row.id} first`);
    near(point.longitude, Number(row.second), 1e-12, `${row.id} second`);
  }
});

test("an MGRS square keeps its digits and zone at every precision (GeoConvert)", () => {
  const rows = readVectors("mgrs-cell.csv", ["source", "p0", "p1", "p2", "p3", "p4", "p5", "utm_ups"]);
  assert.ok(rows.length > 1800);
  const failures = [];
  const beyondUtm = [];
  for (const row of rows) {
    const source = fromMgrs(row.source);
    for (let precision = 0; precision <= 5; precision += 1) {
      const result = coordinateResults(source, precision);
      const code = result.mgrs.replace(/ /g, "");
      if (code !== row[`p${precision}`]) failures.push(`${row.source} p${precision}: ${code}`);
    }
    const [zone, easting, northing] = row.utm_ups.split(" ");
    const letter = zone.slice(-1).toUpperCase();
    const prefix = zone.length === 1 ? `UPS ${letter}` : `${Number(zone.slice(0, -1))}${letter === "S" ? "south" : letter}`;
    const { utmUps } = coordinateResults(source);
    // GeoConvert keeps the zone of a square whose centre lies beyond 80°S or
    // 84°N; UTM ends there, and fromUtmUps would refuse its own library's text.
    if (zone.length > 1 && (source.latitude < -80 || source.latitude >= 84)) {
      beyondUtm.push(row.source);
      if (!utmUps.startsWith("UPS ")) failures.push(`${row.source}: ${utmUps}`);
    } else if (utmUps !== `${prefix}  ${easting} E  ${northing} N`) failures.push(`${row.source}: ${utmUps}`);
    const [, written, hemisphere, x, y] = /^(UPS |\d+)([NS]|south) {2}(\S+) E {2}(\S+) N$/.exec(utmUps);
    const back = fromUtmUps(written === "UPS " ? 0 : written, hemisphere, x, y);
    const [a, b] = [source, back].map((point) => geodesy.geodeticToEcef(point.latitude, point.longitude, 0));
    if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 1e-3) failures.push(`${row.source}: ${utmUps} is read as another place`);
  }
  assert.deepEqual(failures.slice(0, 10), []);
  assert.deepEqual(beyondUtm, ["36XVV99", "45CVM41"]);
});

test("a changed point no longer uses the grid coordinates of its MGRS square", () => {
  const moved = { ...fromMgrs("36SVK88002000"), latitude: 39.5, longitude: 33.5 };
  assert.equal(coordinateResults(moved).mgrs, coordinateResults({ latitude: 39.5, longitude: 33.5 }).mgrs);
});

test("a source grid whose numbers became text is refused", () => {
  const source = fromUtmUps(36, "N", 488016, 4420371);
  assert.equal(coordinateResults(JSON.parse(JSON.stringify(source))).mgrs, "36 S VK 88016 20371");
  for (const change of [{ easting: "488016" }, { northing: null }, { zone: "36" }, { north: "N" }, { zone: 36.5 }]) {
    const changed = { ...source, sourceGrid: { ...source.sourceGrid, ...change } };
    assert.equal(codeOf(() => coordinateResults(changed)).code, "INVALID_ARGUMENT", JSON.stringify(change));
  }
  assert.equal(codeOf(() => library.getUnit("length", "metre")).code, "INVALID_ARGUMENT");
});

test("mgrsFinerThanSource marks digits the source cannot support", () => {
  const flag = (point, precision) => coordinateResults(point, precision).mgrsFinerThanSource;
  const tenMetres = fromMgrs("36SVK88002000");
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((p) => flag(tenMetres, p)), [false, false, false, false, false, true]);
  assert.equal(flag(fromMgrs("36SVK8800220000"), 5), false);
  assert.equal(flag(fromGars("574JK19"), 5), true);
  assert.equal(flag(fromGars("574JK19"), 0), false);
  assert.equal(flag(fromGeoref("NJJK5956"), 2), true);
  assert.equal(flag(fromDecimalDegrees(39.9, 32.8), 5), false);
});

test("the equator entered as 10 000 000 m south stays in the southern grid", () => {
  const south = coordinateResults(fromUtmUps(36, "S", 500000, 10000000));
  assert.equal(south.mgrs, "36 M WE 00000 99999");
  assert.equal(south.mgrs.replace(/ /g, ""), encodeMgrsFromUtmUps(36, false, 500000, 10000000));
  assert.equal(south.utmUps, "36south  500000.000 E  10000000.000 N");
  const north = coordinateResults(fromUtmUps(36, "N", 500000, 0));
  assert.equal(north.mgrs, "36 N WF 00000 00000");
  assert.equal(north.utmUps, "36N  500000.000 E  0.000 N");
});

test("both UTM entry points read numbers alike", () => {
  const expected = fromUtmUps(36, "N", 500000.5, 4420370.5);
  for (const [easting, northing] of [[500000.5, 4420370.5], ["500000.5", "4420370,5"], [" 500000,5 ", "4420370.5"]]) {
    const point = utmUpsInverse(36, true, easting, northing);
    assert.equal(point.latitude, expected.latitude);
    assert.equal(point.longitude, expected.longitude);
    assert.equal(encodeMgrsFromUtmUps(36, true, easting, northing), "36SWK0000020370");
  }
  assert.equal(codeOf(() => utmUpsInverse(36, true, "500,000", 4420370)).code, "INVALID_NUMBER");
  assert.equal(codeOf(() => encodeMgrsFromUtmUps(36, true, 500000, "4,420,370")).code, "INVALID_NUMBER");
});

const NOT_NUMBERS = [null, "", " ", [], [5], ["5"], {}, false, true, new Date(0), 5n, Symbol("5"), () => 5, Object.create(null), "0x10", "NaN", "Infinity"];

test("a wrong type is never read as a number, a flag or a text", () => {
  const point = { latitude: 39.9, longitude: 32.8 };
  const calls = {
    INVALID_NUMBER: [
      (v) => utmUpsInverse(36, true, v, 4420370),
      (v) => utmUpsInverse(36, true, 500000, v),
      (v) => utmUpsInverse(0, true, v, 2000000),
      (v) => encodeMgrsFromUtmUps(36, true, v, 4420370),
      (v) => encodeMgrsFromUtmUps(36, true, 500000, v),
      (v) => fromUtmUps(36, "N", v, 4420370),
      (v) => fromUtmUps(36, "N", 500000, v),
      (v) => fromUtmBand(36, "S", 500000, v),
      (v) => fromDecimalDegrees(v, 32),
      (v) => fromDecimalDegrees(39, v),
      (v) => coordinateResults({ latitude: v, longitude: 32 }),
      (v) => library.encodeGeoref(32, v),
      (v) => geodeticToEcef(39, 32, v),
      (v) => ecefToGeodetic(v, 1, 1),
      (v) => transformCrs("EPSG:4326", "EPSG:3857", v, 39),
      (v) => transformCrs("EPSG:32636", "EPSG:4326", 500000, v),
    ],
    INVALID_ZONE: [
      (v) => utmUpsInverse(v, true, 500000, 4420370),
      (v) => fromUtmUps(v, "N", 500000, 4420370),
      (v) => fromUtmBand(v, "S", 500000, 4420370),
    ],
  };
  for (const [code, functions] of Object.entries(calls)) {
    for (const call of functions) {
      for (const value of NOT_NUMBERS) {
        assert.equal(codeOf(() => call(value)).code, code, `${call} with ${typeof value} ${String(typeof value === "symbol" || value === null ? value === null : Object.prototype.toString.call(value))}`);
      }
    }
  }
  // An object in first place is a named point here, and these have no
  // latitude. An array is not one.
  const first = {
    INVALID_NUMBER: [
      (v) => library.encodeGars(v, 39),
      (v) => library.encodeGeoref(v, 39),
      (v) => geodeticToEcef(v, 32, 0),
    ],
    LATITUDE_OUT_OF_RANGE: [
      (v) => library.encodeMgrs(v, 32),
      (v) => library.utmUpsForward(v, 32),
    ],
  };
  for (const [code, functions] of Object.entries(first)) {
    for (const call of functions) {
      for (const value of NOT_NUMBERS) {
        const isPoint = value !== null && typeof value === "object" && !Array.isArray(value);
        assert.equal(codeOf(() => call(value)).code, isPoint ? "INVALID_ARGUMENT" : code, `${call} with ${typeof value}`);
      }
    }
  }

  for (const north of ["N", "S", "n", "", 0, 1, null, undefined, [], {}]) {
    assert.equal(codeOf(() => utmUpsInverse(36, north, 500000, 4420370)).code, "INVALID_HEMISPHERE");
    assert.equal(codeOf(() => encodeMgrsFromUtmUps(36, north, 500000, 4420370)).code, "INVALID_HEMISPHERE");
  }
  for (const letter of [null, true, ["N"], 1, {}, undefined]) {
    assert.equal(codeOf(() => fromUtmUps(36, letter, 500000, 4420370)).code, "INVALID_HEMISPHERE");
    assert.equal(codeOf(() => fromUtmBand(36, letter, 500000, 4420370)).code, "INVALID_BAND");
  }
  for (const precision of [null, "", " ", [], [3], true, false, {}, 2.5, -1, 6, NaN, "6", "x", 3n]) {
    assert.equal(codeOf(() => coordinateResults(point, precision)).code, "INVALID_PRECISION");
  }
  assert.equal(coordinateResults(point, "3").mgrs, coordinateResults(point, 3).mgrs);

  for (const value of [null, undefined, 5, true, ["36SVK88"], {}, Object.create(null), Symbol("x")]) {
    assert.equal(codeOf(() => decodeMgrs(value)).code, "INVALID_MGRS");
    assert.equal(codeOf(() => decodeGars(value)).code, "INVALID_GARS");
    assert.equal(codeOf(() => decodeGeoref(value)).code, "INVALID_GEOREF");
    assert.equal(codeOf(() => parseNmea(value, "latitude")).code, "INVALID_ANGLE");
  }
  for (const value of [null, undefined, true, ["39"], {}, Object.create(null), 5n]) {
    assert.equal(codeOf(() => fromDms(value, "32E")).code, "INVALID_ANGLE");
    assert.equal(codeOf(() => normalizeEpsg(value)).code, "UNSUPPORTED_CRS");
  }
  // "500,000" is 500 m or 500 km: every metre field refuses it.
  const place = { latitude: 39.9, longitude: 32.8 };
  const axes = { ellipsoid: { a: 3, b: 2, c: 1 } };
  for (const metres of ["500,000", "1,500", "4,114,496"]) {
    assert.equal(codeOf(() => geodesy.directGeodesic(place, 90, metres)).code, "INVALID_NUMBER", metres);
    assert.equal(codeOf(() => geodesy.directTriaxialGeodesic({ beta: 1, omega: 2 }, 90, metres, axes)).code, "INVALID_NUMBER", metres);
    for (const axis of ["x", "y", "z"]) {
      assert.equal(codeOf(() => geodesy.cartesianToTriaxial({ x: 1, y: 1, z: 1, [axis]: metres }, axes)).code, "INVALID_NUMBER", `${axis} ${metres}`);
    }
  }
  assert.ok(geodesy.directGeodesic(place, 90, "500,5").longitude > 32.8);
  assert.equal(codeOf(() => geodesy.triaxialToCartesian({ beta: 1, omega: 2 }, { ...axes, elipsoid: 1 })).code, "INVALID_ARGUMENT");
  for (const options of [null, 5, "x", true, ["latitudeLimit"], { latitudelimit: false }, { latitudeLimit: "false" }, { latitudeLimit: 0 }]) {
    assert.equal(codeOf(() => utmUpsInverse(36, true, 5e5, 4e6, options)).code, "INVALID_ARGUMENT", JSON.stringify(options));
  }
  assert.ok(utmUpsInverse(36, true, 5e5, 4e6, { latitudeLimit: false }).latitude > 36);
  for (const value of [null, undefined, 5, "39,32"]) {
    assert.equal(codeOf(() => coordinateResults(value)).code, "INVALID_ARGUMENT");
  }
});

test("the UTM text of a point at 80°S or 84°N can be read back", () => {
  for (const latitude of [-80, 83.9999999999]) {
    for (let longitude = -180; longitude < 180; longitude += 1) {
      const { utmUps } = coordinateResults(fromDecimalDegrees(latitude, longitude));
      const [, zone, hemisphere, easting, northing] = /^(\d+)(N|south) {2}(\S+) E {2}(\S+) N$/.exec(utmUps);
      const back = fromUtmUps(zone, hemisphere, easting, northing);
      assert.ok(Math.abs(back.latitude - latitude) < 1e-8, `${longitude}: ${utmUps}`);
    }
  }
  // 2 mm beyond it is still refused.
  assert.throws(() => fromUtmUps(36, "S", 500000, 1118414.182), { code: "GRID_COORDINATE_OUT_OF_RANGE" });
});

// "36S 304024 4085894" on a map is in latitude band S, 37° north. Read as south
// it is a valid point 10,000 km away, so the bare letter is not guessed.
test("the letter S is refused exactly where the numbers also fit latitude band S", () => {
  const outcome = (call) => {
    try {
      const { latitude, longitude, sourceGrid } = call();
      return JSON.stringify([latitude, longitude, sourceGrid]);
    } catch (error) {
      return error.code;
    }
  };
  const isCode = (result) => /^[A-Z_]+$/.test(result);
  const failures = [];
  const counts = { ambiguous: 0, south: 0, refused: 0 };
  const check = (zone, easting, northing) => {
    const [letter, word, band] = [
      () => fromUtmUps(zone, "S", easting, northing),
      () => fromUtmUps(zone, "south", easting, northing),
      () => fromUtmBand(zone, "S", easting, northing),
    ].map(outcome);
    const both = !isCode(word) && !isCode(band);
    if (letter !== (both ? "AMBIGUOUS_HEMISPHERE" : word)) failures.push(`${zone}S ${easting} ${northing}: ${letter}`);
    counts[both ? "ambiguous" : isCode(word) ? "refused" : "south"] += 1;
    const [n, north] = ["N", "north"].map((name) => outcome(() => fromUtmUps(zone, name, easting, northing)));
    if (n !== north) failures.push(`${zone}N ${easting} ${northing}: ${n}, not ${north}`);
  };
  for (const zone of [0, 1, 31, 36, 60]) {
    for (let easting = -1; easting <= 1000001; easting += 100000.2) {
      for (let northing = -50000; northing <= 10100000; northing += 50000) check(zone, easting, northing);
    }
  }
  // Metre by metre across both edges of the band, on and far from the meridian.
  for (const easting of [0, 100000, 304024, 500000, 899999.5, 1000000]) {
    for (const [latitude, below, above] of [[32, 3500000, 3600000], [40, 4400000, 4500000]]) {
      let [low, high] = [below, above];
      while (high - low > 1) {
        const middle = Math.round((low + high) / 2);
        if (utmUpsInverse(36, true, easting, middle).latitude < latitude) low = middle;
        else high = middle;
      }
      for (let northing = low - 5; northing <= high + 5; northing += 0.5) check(36, easting, northing);
    }
  }
  assert.deepEqual(failures.slice(0, 10), []);
  for (const [name, count] of Object.entries(counts)) assert.ok(count > 500, `${name}: ${count}`);
});

test("a southern UTM text is never read as latitude band S", () => {
  assert.equal(
    coordinateResults(fromDecimalDegrees(-51.822642, -58.445777)).utmUps,
    "21south  400357.344 E  4257699.394 N",
  );
  assert.equal(
    coordinateResults(fromUtmBand(36, "S", 304024, 4085894)).utmUps,
    "36N  304024.000 E  4085894.000 N",
  );
  for (let latitude = -80; latitude < 0; latitude += 0.25) {
    const longitude = ((latitude * 977) % 180);
    const { utmUps } = coordinateResults(fromDecimalDegrees(latitude, longitude));
    const [, zone, hemisphere, easting, northing] = /^(\d+)(\D+) {2}(\S+) E {2}(\S+) N$/.exec(utmUps);
    assert.equal(hemisphere, "south");
    const back = fromUtmUps(zone, hemisphere, easting, northing);
    assert.ok(Math.abs(back.latitude - latitude) < 1e-8, `${latitude}, ${longitude}: ${utmUps}`);
    assert.throws(() => fromUtmBand(zone, hemisphere, easting, northing), { code: "INVALID_BAND" });
  }
});

test("fromUtmText cuts the text up and the four values decide, as in fromUtmUps and fromUtmBand", () => {
  const outcome = (call) => {
    try {
      return JSON.stringify(call());
    } catch (error) {
      return error.code;
    }
  };
  const failures = [];
  for (const zone of ["0", "1", "36", "60", "61"]) {
    for (const letter of ["N", "S", "n", "s", "north", "South", "C", "F", "k", "R", "T", "X", "I", "A", "nord"]) {
      const reader = /^[C-HJ-MP-RT-X]$/i.test(letter) ? fromUtmBand : fromUtmUps;
      for (const easting of ["166021.443", "304024", "500000,5", "834000", "1000001", "3e5"]) {
        for (const northing of ["0", "1118414.183", "3540435", "4085894", "4257699.394", "4427759", "6200000", "9329005.1", "1e7"]) {
          const expected = outcome(() => reader(zone, letter, easting, northing));
          for (const text of [
            `${zone}${letter} ${easting} ${northing}`,
            `\t${zone} ${letter}\u00a0 ${easting} E  ${northing}\nN `,
            `${zone}${letter} ${easting}mE ${northing}mn`,
          ]) {
            const actual = outcome(() => fromUtmText(text));
            if (actual !== expected) failures.push(`${JSON.stringify(text)}: ${actual}, not ${expected}`);
          }
        }
      }
    }
  }
  assert.deepEqual(failures.slice(0, 10), []);
});

test("every UTM/UPS text the library writes is read back by fromUtmText", () => {
  // Away from the zone borders, 80°S and 84°N: rounded to millimetres, a point
  // on one of them can lie just beyond it and be written in the next zone.
  for (let latitude = -89.9; latitude < 90; latitude += 0.5) {
    const longitude = (latitude * 977 + 0.123) % 180;
    for (const precision of [0, 5]) {
      const { utmUps } = coordinateResults(fromDecimalDegrees(latitude, longitude), precision);
      const read = fromUtmText(utmUps);
      assert.equal(coordinateResults(read, precision).utmUps, utmUps);
      assert.ok(Math.abs(read.latitude - latitude) < 1e-8, `${latitude}, ${longitude}: ${utmUps}`);
    }
  }
  assert.equal(coordinateResults(fromMgrs("48XWU"), 0).utmUps.slice(0, 5), "UPS N");
  assert.equal(fromUtmText(coordinateResults(fromMgrs("48XWU"), 0).utmUps).sourceGrid.zone, 0);
});

test("fromUtmText refuses what is not a text, and long texts quickly", () => {
  for (const value of [undefined, null, 36, true, {}, [], ["36N 304024 4085894"], new String("36N 304024 4085894"), Symbol("x"), 1n]) {
    assert.equal(codeOf(() => fromUtmText(value)).code, "INVALID_UTM");
  }
  const start = Date.now();
  for (const part of [" ", "\u00a0", "1", "N", "E", "mE", "1 ", "E "]) {
    for (const text of [`36N 1${part.repeat(200000)}x`, `${part.repeat(200000)}x`]) {
      assert.throws(() => fromUtmText(text), { name: "ConvertToolsError" });
    }
  }
  assert.ok(Date.now() - start < 5000);
});

test("NaN and infinities are refused where a grid coordinate is expected", () => {
  for (const value of [NaN, Infinity, -Infinity]) {
    assert.equal(codeOf(() => utmUpsInverse(36, true, value, 4420370)).code, "GRID_COORDINATE_OUT_OF_RANGE");
    assert.equal(codeOf(() => utmUpsInverse(0, false, 2000000, value)).code, "GRID_COORDINATE_OUT_OF_RANGE");
    assert.equal(codeOf(() => fromUtmUps(36, "N", value, 4420370)).code, "INVALID_NUMBER");
  }
});

test("codes.map(decodeMgrs) fails instead of decoding the first code to a corner", () => {
  assert.equal(codeOf(() => ["36SVK8801520370"].map(decodeMgrs)).code, "INVALID_ARGUMENT");
  for (const center of [0, 1, null, "false", {}]) {
    assert.equal(codeOf(() => decodeMgrs("36SVK88", center)).code, "INVALID_ARGUMENT");
  }
  assert.equal(decodeMgrs("36SVK88", undefined).easting, 485000);
  assert.equal(decodeMgrs("36SVK88", false).easting, 480000);
});

test("Web Mercator is exact on the equator and accepts its rounded world edge", () => {
  assert.equal(transformCrs(4326, 3857, 32, 0).y, 0);
  assert.equal(transformCrs(3857, 4326, 20037508.34278925, 0).x, 180);
  assert.equal(transformCrs(3857, 4326, "-20037508.34278925", "20037508.34278925").x, -180);
  assert.equal(codeOf(() => transformCrs(3857, 4326, 20037508.342791, 0)).code, "OUTSIDE_CRS_DOMAIN");
  // y = a·ln((1 + sin φ) / cos φ) computed with 70-digit arithmetic
  for (const [latitude, y] of [
    [0.0001, 11.131949079333008],
    [45, 5621521.486192067],
    [-60.5, -8511908.69220489],
    [84.90881633501147, 19856451.278973076],
  ]) {
    near(transformCrs(4326, 3857, 0, latitude).y, y, 5e-9, `${latitude} degrees`);
  }
});

test("EPSG codes are written without leading zeros", () => {
  for (const value of [4326, "4326", "epsg:4326", " EPSG:04326 "]) assert.equal(normalizeEpsg(value), "EPSG:4326");
});

test("formatRational still formats plain values", () => {
  assert.equal(formatRational("2.71828", 3), "2.718");
});

test("every geodesy export of the input rules is also a root export", () => {
  for (const name of ["encodeMgrsFromUtmUps", "fromUtmBand", "fromUtmUps", "utmUpsInverse"]) {
    assert.equal(library[name], geodesy[name], name);
  }
});
