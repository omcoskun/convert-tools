// The functions that take two numbers do not agree on their order: encodeMgrs
// takes latitude first, encodeGars longitude first. Each also takes one object
// with latitude and longitude, whose order cannot be mistaken. Java has the
// same overloads and reads the same contracts/named-point-cases.csv.

import assert from "node:assert/strict";
import test from "node:test";
import {
  coordinateResults,
  createLocalFrame,
  decodeMgrs,
  ecefToGeodetic,
  encodeGars,
  encodeGeoref,
  encodeMgrs,
  encodeMgrsFromUtmUps,
  fromDecimalDegrees,
  fromGars,
  fromGeoref,
  fromMgrs,
  fromUtmBand,
  fromUtmUps,
  geodeticToEcef,
  gridFactors,
  utmUpsForward,
  utmUpsInverse,
} from "@omcoskun/convert-tools";
import { readCsv, readVectors, unescapeCell } from "./support/vectors.mjs";

const CONTRACTS = new URL("../../../contracts/", import.meta.url);
const hasCode = (code) => (error) => error.code === code;
const code = (run) => {
  try {
    run();
    return "accepted";
  } catch (error) {
    return error.code;
  }
};

// The positional call each named call stands for.
const FUNCTIONS = {
  encodeMgrs: [encodeMgrs, (p) => encodeMgrs(p.latitude, p.longitude)],
  encodeGars: [encodeGars, (p) => encodeGars(p.longitude, p.latitude)],
  encodeGeoref: [encodeGeoref, (p) => encodeGeoref(p.longitude, p.latitude)],
  utmUpsForward: [utmUpsForward, (p) => utmUpsForward(p.latitude, p.longitude)],
  geodeticToEcef: [geodeticToEcef, (p) => geodeticToEcef(p.latitude, p.longitude)],
};

const POINTS = [
  [39.933365, 32.859742], [32.859742, 39.933365], [-33.8567844, 151.2152967], [0, 0], [-0, -0],
  [90, 180], [-90, -180], [84, 10], [83.999999999, 10], [-80, 3], [-80.000000001, 3], [60, 5], [78, 20],
].map(([latitude, longitude]) => ({ latitude, longitude }));

test("one object gives exactly what the two numbers give", () => {
  for (const [name, [named, positional]] of Object.entries(FUNCTIONS)) {
    for (const point of POINTS) assert.deepEqual(named(point), positional(point), `${name} ${JSON.stringify(point)}`);
  }
  for (const { latitude, longitude } of POINTS) {
    for (let precision = 0; precision <= 5; precision += 1) {
      assert.equal(encodeMgrs({ latitude, longitude }, precision), encodeMgrs(latitude, longitude, precision));
      assert.equal(encodeGeoref({ latitude, longitude }, precision), encodeGeoref(longitude, latitude, precision));
    }
    assert.deepEqual(geodeticToEcef({ latitude, longitude, height: 1250.5 }), geodeticToEcef(latitude, longitude, 1250.5));
    assert.deepEqual(geodeticToEcef({ latitude, longitude, height: "1250,5" }), geodeticToEcef(latitude, longitude, 1250.5));
  }
});

test("named points give the codes in contracts/named-point-cases.csv", () => {
  const point = (a, b) => ({ latitude: Number(a), longitude: Number(b) });
  const operations = {
    "mgrs-of-point": ({ a, b, c }) => encodeMgrs(point(a, b), Number(c)),
    "mgrs-of-mgrs": ({ a, b }) => encodeMgrs(fromMgrs(a), Number(b)),
    "mgrs-of-utm-ups": ({ a, b, c, d }) => encodeMgrs(fromUtmUps(a, b, c, d)),
    "mgrs-of-utm-band": ({ a, b, c, d }) => encodeMgrs(fromUtmBand(a, b, c, d)),
    "gars-of-point": ({ a, b }) => encodeGars(point(a, b)),
    "georef-of-point": ({ a, b, c }) => encodeGeoref(point(a, b), Number(c)),
  };
  const rows = readCsv(new URL("named-point-cases.csv", CONTRACTS), ["id", "operation", "a", "b", "c", "d", "first", "second"]);
  assert.equal(rows.length, 31);
  for (const row of rows) {
    const cells = Object.fromEntries(Object.entries(row).map(([key, cell]) => [key, unescapeCell(cell)]));
    assert.equal(operations[row.operation](cells), row.first, row.id);
  }
});

// Whole metres and the zone of an MGRS code live in sourceGrid. Latitude and
// longitude alone give another code for 840 of the 1853 rows of mgrs-cell.csv.
test("encodeMgrs(source, p) is coordinateResults(source, p).mgrs for every kind of source", () => {
  const sources = [
    ...readVectors("mgrs-cell.csv").map((row) => fromMgrs(row.source)),
    ...POINTS,
    ...POINTS.map((p) => fromDecimalDegrees(p.latitude, p.longitude)),
    fromGars("426LV24"),
    fromGeoref("QJCK51585600"),
    fromUtmBand(36, "S", 500000, 4420370),
    fromUtmUps(36, "N", 800000.5, 4420370.5),
    // Points whose latitude was changed afterwards, or that are text.
    { ...fromMgrs("36SVK88002000"), latitude: 39.5 },
    { ...fromUtmUps(36, "N", 500000, 4420370), longitude: 33.1 },
    { latitude: "39,933365", longitude: "32.859742" },
    { ...fromUtmUps(36, "N", 500000, 4420370), latitude: "39.5" },
  ];
  for (let index = 0; index < 400; index += 1) {
    const zone = 1 + ((index * 7) % 60);
    const north = index % 2 === 0;
    sources.push(fromUtmUps(zone, north ? "north" : "south", 300000 + index * 997, north ? index * 21001 : 9999999 - index * 21001));
    sources.push(fromUtmUps(0, north ? "N" : "S", 1500000 + index * 2503, 2000000 + index * 7));
  }
  const failures = [];
  for (const source of sources) {
    for (let precision = 0; precision <= 5; precision += 1) {
      const expected = coordinateResults(source, precision).mgrs.replace(/ /g, "");
      const actual = encodeMgrs(source, precision);
      if (actual !== expected) failures.push(`${JSON.stringify(source)} p${precision}: ${actual}, not ${expected}`);
    }
  }
  assert.deepEqual(failures.slice(0, 5), []);
});

// decodeMgrs has the grid values beside the point, fromMgrs in sourceGrid.
// Without them, a finer code named the neighbouring square in 57 % of cases.
test("a result of decodeMgrs keeps its digits and its zone", () => {
  assert.equal(encodeMgrs(decodeMgrs("36SVK82"), 2), "36SVK8525");
  assert.equal(encodeMgrs(decodeMgrs("36SVK82", false), 2), "36SVK8020");
  const rows = readVectors("mgrs-cell.csv");
  assert.equal(rows.length, 1853);
  for (const { source } of rows) {
    const [centre, corner, parsed] = [decodeMgrs(source), decodeMgrs(source, false), fromMgrs(source)];
    for (let precision = 0; precision <= 5; precision += 1) {
      const label = `${source} p${precision}`;
      assert.equal(encodeMgrs(centre, precision), encodeMgrs(parsed, precision), label);
      const [actual, expected] = [coordinateResults(centre, precision), coordinateResults(parsed, precision)];
      assert.equal(actual.mgrs, expected.mgrs, label);
      assert.equal(actual.utmUps, expected.utmUps, label);
      const { zone, north, easting, northing } = corner;
      const direct = encodeMgrsFromUtmUps(zone, north, easting, northing, precision);
      assert.equal(encodeMgrs(corner, precision), direct, label);
      assert.equal(coordinateResults(corner, precision).mgrs.replace(/ /g, ""), direct, label);
    }
  }
});

test("zone, north, easting and northing beside a point count as its sourceGrid does", () => {
  const cell = decodeMgrs("36SVK88002000");
  const same = (point, label) => {
    const plain = { latitude: point.latitude, longitude: point.longitude };
    assert.equal(encodeMgrs(point), encodeMgrs(plain), label);
    assert.deepEqual(coordinateResults(point), coordinateResults(plain), label);
  };
  // They belong to another place, or are something else under the same names.
  for (const other of [
    { latitude: 39.5 }, { longitude: 33.1 }, { zone: 35 }, { zone: 36.5 }, { zone: "36" }, { zone: undefined }, { zone: null },
    { north: false }, { north: "N" }, { north: undefined }, { easting: 488006 }, { easting: String(cell.easting) }, { easting: NaN },
    { easting: undefined }, { northing: 4420006 }, { northing: Infinity }, { northing: null },
  ]) same({ ...cell, ...other }, JSON.stringify(other));
  // Not from decodeMgrs: the coordinates in the standard zone are kept, those
  // in another zone are not, even where MGRS has no square for them.
  const beside = (zone, easting, northing) => ({ ...utmUpsInverse(zone, true, easting, northing), zone, north: true, easting, northing });
  assert.equal(encodeMgrs(beside(36, 485000, 4425000)), "36SVK8500025000");
  assert.equal(coordinateResults(beside(36, 485000, 4425000)).mgrs, "36 S VK 85000 25000");
  for (const easting of [50000, 150000]) same(beside(36, easting, 4000000), `zone 36, ${easting} m`);
  for (const other of [{ zone: 99 }, { zone: 0 }, { easting: 5e9 }, { northing: -1 }]) {
    same({ ...beside(36, 485000, 4425000), ...other }, JSON.stringify(other));
  }
  // A square is refused where fromMgrs is.
  for (const [other, expected] of [[{ zone: 99 }, "INVALID_ZONE"], [{ easting: 5e9 }, "GRID_COORDINATE_OUT_OF_RANGE"]]) {
    const parsed = fromMgrs("36SVK88002000");
    assert.throws(() => encodeMgrs({ ...parsed, sourceGrid: { ...parsed.sourceGrid, ...other } }), hasCode(expected));
    assert.throws(() => encodeMgrs({ ...cell, ...other }), hasCode(expected));
  }
  // sourceGrid is what the point was entered with, so it goes first.
  assert.equal(encodeMgrs({ ...cell, sourceGrid: { ...cell, zone: 35 } }), encodeMgrs(cell.latitude, cell.longitude));
  assert.throws(() => encodeMgrs({ ...cell, sourceGrid: 5 }), hasCode("INVALID_ARGUMENT"));
});

test("a source of the wrong shape is refused as coordinateResults refuses it", () => {
  const source = fromUtmUps(36, "N", 500000, 4420370);
  for (const sourceGrid of [{ ...source.sourceGrid, easting: "500000" }, { ...source.sourceGrid, north: "N" }, 5]) {
    assert.throws(() => coordinateResults({ ...source, sourceGrid }), hasCode("INVALID_ARGUMENT"));
    assert.throws(() => encodeMgrs({ ...source, sourceGrid }), hasCode("INVALID_ARGUMENT"));
  }
  // Only encodeMgrs looks at sourceGrid.
  const broken = { ...source, sourceGrid: 5 };
  assert.deepEqual(utmUpsForward(broken), utmUpsForward(source.latitude, source.longitude));
  assert.equal(encodeGars(broken), encodeGars(source.longitude, source.latitude));
});

test("geodeticToEcef takes a result of ecefToGeodetic back", () => {
  const geodetic = ecefToGeodetic(4114496.25, 2657639.5, 4072403.75);
  const { x, y, z } = geodeticToEcef(geodetic);
  assert.ok(Math.hypot(x - 4114496.25, y - 2657639.5, z - 4072403.75) < 2e-9);
});

test("a named point without latitude or longitude is INVALID_ARGUMENT", () => {
  const shapes = [
    {}, { latitude: 39 }, { longitude: 32 }, { latitude: 39, longitude: undefined }, { lat: 39, lng: 32 },
    new Map([["latitude", 39], ["longitude", 32]]), new Date(0),
  ];
  for (const [name, [named]] of Object.entries(FUNCTIONS)) {
    for (const shape of shapes) assert.equal(code(() => named(shape)), "INVALID_ARGUMENT", `${name} ${JSON.stringify(shape)}`);
  }
});

test("an argument left over after a named point is INVALID_ARGUMENT", () => {
  const point = { latitude: 39.9, longitude: 32.8 };
  const calls = {
    "encodeGars(point, 32)": () => encodeGars(point, 32),
    "encodeGars(point, null)": () => encodeGars(point, null),
    "encodeGars(point, undefined, 1)": () => encodeGars(point, undefined, 1),
    "encodeMgrs(point, 5, 5)": () => encodeMgrs(point, 5, 5),
    "encodeMgrs(point, undefined, 3)": () => encodeMgrs(point, undefined, 3),
    "encodeGeoref(point, 4, 4)": () => encodeGeoref(point, 4, 4),
    "utmUpsForward(point, 32)": () => utmUpsForward(point, 32),
    "geodeticToEcef(point, 900)": () => geodeticToEcef(point, 900),
    "geodeticToEcef(point, undefined, 900)": () => geodeticToEcef(point, undefined, 900),
  };
  for (const [name, call] of Object.entries(calls)) assert.equal(code(call), "INVALID_ARGUMENT", name);
  // map passes the index and the array too: better an error than a precision
  // taken from the index.
  for (const [name, [named]] of Object.entries(FUNCTIONS)) {
    assert.equal(code(() => [point, point].map(named)), "INVALID_ARGUMENT", name);
  }
  // undefined is an argument that was not given.
  assert.equal(encodeMgrs(point, undefined, undefined), encodeMgrs(point, 5));
  assert.equal(encodeGars(point, undefined), encodeGars(point));
});

test("numbers of a named point get the codes of the positional call", () => {
  const bad = [NaN, Infinity, -Infinity, null, true, [39], 90.5, -91, 180.5, 200];
  for (const [name, [named, positional]] of Object.entries(FUNCTIONS)) {
    for (const value of bad) {
      for (const point of [{ latitude: value, longitude: 32 }, { latitude: 39, longitude: value }]) {
        assert.equal(code(() => named(point)), code(() => positional(point)), `${name} ${JSON.stringify(point)}`);
      }
    }
    assert.equal(code(() => named({ latitude: "abc", longitude: 32 })), "INVALID_NUMBER", name);
  }
  const point = { latitude: 39.9, longitude: 32.8 };
  for (const precision of [6, -1, 1.5, "5", null, NaN]) {
    assert.equal(code(() => encodeMgrs(point, precision)), "INVALID_PRECISION");
    assert.equal(code(() => encodeGeoref(point, precision)), "INVALID_PRECISION");
  }
  for (const height of ["500,000", NaN, null, "x"]) {
    assert.equal(code(() => geodeticToEcef({ ...point, height })), "INVALID_NUMBER", String(height));
  }
});

test("the calls of 1.2.0 with something else in first place keep their error codes", () => {
  for (const value of [null, undefined, "39", [39, 32], true]) {
    assert.equal(code(() => encodeMgrs(value, 32)), "LATITUDE_OUT_OF_RANGE", String(value));
    assert.equal(code(() => utmUpsForward(value, 32)), "LATITUDE_OUT_OF_RANGE", String(value));
  }
  for (const value of [null, undefined, [39, 32], true]) {
    assert.equal(code(() => encodeGars(value, 32)), "INVALID_NUMBER", String(value));
    assert.equal(code(() => encodeGeoref(value, 32)), "INVALID_NUMBER", String(value));
    assert.equal(code(() => geodeticToEcef(value, 32)), "INVALID_NUMBER", String(value));
  }
  assert.deepEqual(
    [encodeMgrs, encodeGars, encodeGeoref, utmUpsForward, geodeticToEcef].map((f) => f.length),
    [2, 2, 2, 2, 2],
  );
});

// The grid values a point was entered with count only while they describe the
// point: same zone, same pole, within 1 µm.
test("encodeMgrs(source) follows the point when its grid values belong elsewhere", () => {
  const southPole = {
    latitude: -90,
    longitude: 0,
    sourceKind: "point",
    sourceGrid: { zone: 0, north: true, easting: 2000000, northing: 2000000 },
  };
  assert.equal(encodeMgrs(southPole), "BAN0000000000");
  const source = fromUtmUps(36, "N", 488016.0002, 4420371);
  const half = { ...source, sourceGrid: { ...source.sourceGrid, easting: 488015.9998 } };
  assert.equal(encodeMgrs(source), "36SVK8801620371");
  assert.equal(encodeMgrs(half), "36SVK8801620371");
});

// transformTurkiyePoint returns ED50 and TUREF points that have latitude and
// longitude too. Taken as WGS 84, an ED50 point would be 112 m off here.
test("a point that names another CRS than WGS 84 is refused", () => {
  const ankara = { latitude: 39.933365, longitude: 32.859742 };
  const calls = {
    encodeMgrs, encodeGars, encodeGeoref, utmUpsForward, geodeticToEcef, gridFactors, coordinateResults, createLocalFrame,
    toEnu: createLocalFrame({ ...ankara, height: 0 }).toEnu,
    toNed: createLocalFrame({ ...ankara, height: 0 }).toNed,
  };
  for (const [name, call] of Object.entries(calls)) {
    const plain = call({ ...ankara, height: 0 });
    for (const crs of ["EPSG:4326", "EPSG:4979", 4326, "4979", " epsg:4326 ", undefined]) {
      const result = call({ ...ankara, height: 0, crs });
      if (name !== "createLocalFrame") assert.deepEqual(result, plain, `${name} ${crs}`);
    }
    for (const crs of ["EPSG:4230", "EPSG:5252", 5251, "EPSG:3857", "ED50", "", null, {}]) {
      assert.throws(() => call({ ...ankara, height: 0, crs }), hasCode("UNSUPPORTED_CRS"), `${name} ${String(crs)}`);
    }
  }
});
