import assert from "node:assert/strict";
import test from "node:test";
import { inspect } from "node:util";
import { runInNewContext } from "node:vm";
import {
  ConvertToolsError,
  WGS84,
  directGeodesic,
  inverseGeodesic,
  measureGeodesicPolyline,
  sampleGeodesicPath,
} from "@omcoskun/convert-tools/geodesy";

const ANKARA = { latitude: 39.933365, longitude: 32.859742 };
const ISTANBUL = { latitude: 41.0082, longitude: 28.9784 };

// Every biaxial function, as a function of its options.
const WITH_OPTIONS = {
  inverseGeodesic: (options) => inverseGeodesic(ANKARA, ISTANBUL, options),
  directGeodesic: (options) => directGeodesic(ANKARA, 45, 1000, options),
  measureGeodesicPolyline: (options) =>
    measureGeodesicPolyline([ANKARA, ISTANBUL], options),
  "measureGeodesicPolyline, one point": (options) =>
    measureGeodesicPolyline([ANKARA], options),
  "measureGeodesicPolyline, no point": (options) =>
    measureGeodesicPolyline([], options),
  sampleGeodesicPath: (options) =>
    sampleGeodesicPath(ANKARA, ISTANBUL, options),
};

function throwsCode(call, code, label) {
  assert.throws(
    call,
    (error) => error instanceof ConvertToolsError && error.code === code,
    label,
  );
}

test("options that are not a plain object are refused", () => {
  class Options {
    ellipsoid = WGS84;
  }
  for (const [name, call] of Object.entries(WITH_OPTIONS)) {
    for (const options of [
      null,
      "WGS84",
      "",
      0,
      1,
      true,
      false,
      [],
      [WGS84],
      () => ({}),
      Symbol("options"),
      new Map([["ellipsoid", WGS84]]),
      new Options(),
      Object.create({ ellipsoid: WGS84 }),
    ]) {
      throwsCode(
        () => call(options),
        "INVALID_ARGUMENT",
        `${name}: ${inspect(options)}`,
      );
    }
    assert.doesNotThrow(() => call(undefined), name);
    assert.doesNotThrow(() => call({}), name);
    assert.doesNotThrow(() => call({ ellipsoid: undefined }), name);
    assert.doesNotThrow(
      () => call(Object.assign(Object.create(null), { ellipsoid: WGS84 })),
      name,
    );
    // A plain object of another realm, such as an iframe.
    assert.doesNotThrow(
      () => call(runInNewContext("({ ellipsoid: { a: 6378137, f: 0 } })")),
      name,
    );
  }
});

test("option names that are not known are refused, not ignored", () => {
  for (const [name, call] of Object.entries(WITH_OPTIONS)) {
    for (const options of [
      { a: 6378388, f: 1 / 297 }, // meant as { ellipsoid: { a, f } }
      { Ellipsoid: WGS84 },
      { ellipsoid: WGS84, maxSegmentMeters: 1000 },
      { maxPoint: 3 },
      WGS84,
    ]) {
      throwsCode(
        () => call(options),
        "INVALID_ARGUMENT",
        `${name}: ${Object.keys(options)}`,
      );
    }
    assert.doesNotThrow(
      () => call({ ellipsoid: WGS84, tolerance: 1e-12, maxIterations: 50 }),
      name,
    );
    // maxSegmentMetres and maxPoints belong to sampleGeodesicPath alone.
    const spacing = () => call({ maxSegmentMetres: 1e5, maxPoints: 10 });
    if (name === "sampleGeodesicPath") assert.doesNotThrow(spacing);
    else throwsCode(spacing, "INVALID_ARGUMENT", `${name}: path options`);
  }
});

test("the ellipsoid needs numeric a and f and a matching b", () => {
  const f = 1 / 297;
  const a = 6378388;
  const b = a * (1 - f);
  for (const [name, call] of Object.entries(WITH_OPTIONS)) {
    for (const ellipsoid of [
      { a, f: null }, // null, "", [] and false used to mean a sphere
      { a, f: "" },
      { a, f: [] },
      { a, f: false },
      { a, f: "0.0033670033670033669" },
      { a, f: NaN },
      { a, f: 1 },
      { a, f: -1 },
      { a },
      { a: "6378388", f },
      { a: [a], f },
      { a: 6378388n, f },
      { a, f: 0n },
      { a, f: Symbol("f") },
      { a: Infinity, f },
      { a: 0, f },
      { a: -a, f },
      { f },
      {},
      [],
      "WGS84",
      6378388,
      true,
      { a, f, b: 1000 },
      { a, f, b: a }, // the sphere of radius a
      { a, f, b: b + 1.1 },
      { a, f, b: b - 1.1 },
      { a, f, b: String(b) },
      { a, f, b: NaN },
      { a, f, b: 0 },
      { a, f, b: -b },
    ]) {
      throwsCode(
        () => call({ ellipsoid }),
        "INVALID_ARGUMENT",
        `${name}: ${inspect(ellipsoid)}`,
      );
    }
    // b as tables print it, to a metre or a millimetre, and no b at all.
    for (const ellipsoid of [
      { a, f },
      { a, f, b: null },
      { a, f, b },
      { a, f, b: 6356911.946 },
      { a, f, b: 6356912 },
      { a, f, b: b + 0.9 },
      WGS84,
    ]) {
      assert.doesNotThrow(
        () => call({ ellipsoid }),
        `${name}: ${inspect(ellipsoid)}`,
      );
    }
  }
  // b is only a check: a and f alone define the ellipsoid.
  assert.equal(
    inverseGeodesic(ANKARA, ISTANBUL, { ellipsoid: { a, f, b: 6356911.946 } })
      .distanceMetres,
    inverseGeodesic(ANKARA, ISTANBUL, { ellipsoid: { a, f } }).distanceMetres,
  );
});

test("points that are not objects are refused", () => {
  const calls = {
    "inverse start": (point) => inverseGeodesic(point, ISTANBUL),
    "inverse end": (point) => inverseGeodesic(ANKARA, point),
    direct: (point) => directGeodesic(point, 45, 1000),
    "path start": (point) => sampleGeodesicPath(point, ISTANBUL),
    "path end": (point) => sampleGeodesicPath(ANKARA, point),
    "polyline, only point": (point) => measureGeodesicPolyline([point]),
    "polyline, first point": (point) =>
      measureGeodesicPolyline([point, ISTANBUL]),
    "polyline, last point": (point) =>
      measureGeodesicPolyline([ANKARA, ISTANBUL, point]),
  };
  for (const [name, call] of Object.entries(calls)) {
    for (const point of [null, undefined, "41,29", 41, true, [41, 29], () => 1]) {
      throwsCode(() => call(point), "INVALID_ARGUMENT", `${name}: ${inspect(point)}`);
    }
    throwsCode(() => call({}), "INVALID_NUMBER", name);
    throwsCode(
      () => call({ latitude: 999, longitude: 0 }),
      "LATITUDE_OUT_OF_RANGE",
      name,
    );
    throwsCode(
      () => call({ latitude: 0, longitude: 999 }),
      "LONGITUDE_OUT_OF_RANGE",
      name,
    );
  }
  throwsCode(
    () => measureGeodesicPolyline(new Array(1)),
    "INVALID_ARGUMENT",
    "hole",
  );
  throwsCode(() => measureGeodesicPolyline(null), "INVALID_ARGUMENT", "null");
});

test("a polyline of zero or one valid point has length zero", () => {
  const sphere = { a: 6371000, f: 0 };
  for (const points of [[], [ANKARA]]) {
    for (const [options, id] of [
      [undefined, "WGS84"],
      [{ ellipsoid: { ...sphere, id: "SPHERE" } }, "SPHERE"],
      // The same name that a polyline with segments reports.
      [{ ellipsoid: sphere }, "CUSTOM"],
    ]) {
      assert.deepEqual(measureGeodesicPolyline(points, options), {
        distanceMetres: 0,
        segmentCount: 0,
        ellipsoid: id,
        algorithm: "ellipsoidal-segments",
        segments: [],
      });
    }
  }
  assert.equal(
    measureGeodesicPolyline([ANKARA, ISTANBUL], { ellipsoid: sphere }).ellipsoid,
    "CUSTOM",
  );
});
