// transformPoint: positions with named coordinates between any two supported
// CRSs. Expected values: transformCrs, geodeticToEcef and ecefToGeodetic, which
// have their own reference vectors, and PROJ (cs2cs) for the 3D chains.

import assert from "node:assert/strict";
import test from "node:test";
import {
  SUPPORTED_CRS_CODES,
  ecefToGeodetic,
  geodeticToEcef,
  getCrs,
  transformCrs,
  transformPoint,
  utmUpsForward,
} from "@omcoskun/convert-tools";
import { readVectors } from "./support/vectors.mjs";

const ankara = { crs: "EPSG:4326", latitude: 39.933365, longitude: 32.859742 };
const ankara3d = { ...ankara, crs: "EPSG:4979", height: 938.25 };
const KINDS_2D = ["geographic", "projected"];
const AXES = ["latitude", "longitude", "height", "easting", "northing", "x", "y", "z"];

const thrown = (run) => {
  try {
    run();
  } catch (error) {
    return error;
  }
  return { code: "accepted", message: "" };
};
const xy = (point) => ("easting" in point ? [point.easting, point.northing] : [point.longitude, point.latitude]);

test("2D pairs give exactly the numbers of transformCrs", () => {
  let count = 0;
  for (const row of readVectors("coordinate-projections.csv")) {
    const point = { crs: "EPSG:4326", latitude: row.latitude, longitude: row.longitude };
    const expected = transformCrs("EPSG:4326", row.target_crs, row.longitude, row.latitude);
    const result = transformPoint(point, row.target_crs);
    assert.deepEqual(result, { crs: row.target_crs, easting: expected.x, northing: expected.y }, row.id);
    // Back, and across to Web Mercator without naming WGS 84.
    for (const target of ["EPSG:4326", "EPSG:3857"]) {
      if (target === row.target_crs) continue;
      let other;
      try {
        other = transformCrs(row.target_crs, target, expected.x, expected.y);
      } catch (error) {
        assert.equal(thrown(() => transformPoint(result, target)).code, error.code, row.id);
        continue;
      }
      assert.deepEqual(xy(transformPoint(result, target)), [other.x, other.y], `${row.id} ${target}`);
      count += 1;
    }
  }
  assert.ok(count > 1000, String(count));
});

test("4979 and 4978 give exactly geodeticToEcef and ecefToGeodetic", () => {
  const count = { forward: 0, reverse: 0 };
  for (const { id, direction, latitude, longitude, height, x, y, z } of readVectors("ecef.csv")) {
    count[direction] += 1;
    if (direction === "forward") {
      const expected = { crs: "EPSG:4978", ...geodeticToEcef(latitude, longitude, height) };
      assert.deepEqual(transformPoint({ crs: 4979, latitude, longitude, height }, 4978), expected, id);
    } else {
      const expected = { crs: "EPSG:4979", ...ecefToGeodetic(x, y, z) };
      assert.deepEqual(transformPoint({ crs: 4978, x, y, z }, 4979), expected, id);
    }
  }
  assert.ok(count.forward > 100 && count.reverse > 100, JSON.stringify(count));
});

test("3D to 2D drops the height", () => {
  assert.deepEqual(transformPoint(ankara3d, "EPSG:4326"), ankara);
  assert.deepEqual(transformPoint({ ...ankara3d, height: -5000 }, 32636), transformPoint(ankara, 32636));
  const cartesian = transformPoint(ankara3d, 4978);
  const { latitude, longitude } = ecefToGeodetic(cartesian.x, cartesian.y, cartesian.z);
  assert.deepEqual(transformPoint(cartesian, 4326), { crs: "EPSG:4326", latitude, longitude });
  for (const target of [3857, 32636]) {
    assert.deepEqual(transformPoint(cartesian, target), transformPoint({ crs: 4326, latitude, longitude }, target));
  }
});

// `echo "39.933365 32.859742 938.25" | cs2cs -f %.6f EPSG:4979 EPSG:4978`, and
// that result with `EPSG:4978 EPSG:32636` (E N h; h is not returned here).
test("the 3D chain agrees with PROJ", () => {
  const { x, y, z } = transformPoint(ankara3d, 4978);
  const { easting, northing } = transformPoint({ crs: 4978, x, y, z }, 32636);
  for (const [actual, expected] of [
    [x, 4114477.2577038], [y, 2657675.6757883], [z, 4072917.2957547], [easting, 488015.9877823], [northing, 4420370.8436375],
  ]) assert.ok(Math.abs(actual - expected) < 1e-6, `${actual}, PROJ ${expected}`);
});

test("2D to 3D is refused: a 2D position has no height", () => {
  const sources = [ankara, transformPoint(ankara, 32636), transformPoint(ankara, 3857)];
  for (const source of sources) {
    for (const target of ["EPSG:4978", "EPSG:4979"]) {
      const { code, message } = thrown(() => transformPoint(source, target));
      assert.equal(code, "INVALID_ARGUMENT", `${source.crs} ${target}`);
      assert.match(message, /height/);
      assert.match(message, /EPSG:4979/);
    }
  }
});

test("every pair of kinds works or is refused, and a result can go in again", () => {
  const start = (code) => {
    const { west, south } = getCrs(code).areaOfUse;
    return transformPoint({ crs: 4979, latitude: south + 1, longitude: west + 1, height: 10 }, code);
  };
  for (const source of SUPPORTED_CRS_CODES) {
    const point = start(source);
    const { axes, kind } = getCrs(source);
    // The keys come in the order of the EPSG axes, after crs.
    assert.deepEqual(Object.keys(point), ["crs", ...axes], source);
    assert.equal(point.crs, source);
    for (const target of ["EPSG:4326", "EPSG:4978", "EPSG:4979", source]) {
      const to3d = !KINDS_2D.includes(getCrs(target).kind) && KINDS_2D.includes(kind);
      const outcome = thrown(() => {
        const result = transformPoint(point, target);
        assert.deepEqual(Object.keys(result), ["crs", ...getCrs(target).axes]);
        transformPoint(result, target);
      });
      assert.equal(outcome.code, to3d ? "INVALID_ARGUMENT" : "accepted", `${source} ${target} ${outcome.message}`);
    }
  }
});

test("the same source and target give the parsed numbers", () => {
  const points = [
    ankara, ankara3d, { crs: "EPSG:4326", latitude: -0, longitude: -180 },
    { crs: "EPSG:32636", easting: 500000.123, northing: 4420370 },
    { crs: "EPSG:3857", easting: 1000000.1, northing: 20037508.34278925 },
    { crs: "EPSG:5041", easting: 2000000, northing: 2000000 },
    { crs: "EPSG:4978", x: 1, y: -2, z: 1e12 },
  ];
  for (const point of points) {
    const result = transformPoint(point, point.crs);
    assert.deepEqual(result, point);
    assert.notEqual(result, point, "a new object");
  }
  assert.deepEqual(
    transformPoint({ crs: "epsg:04326", latitude: "39,5", longitude: " 32.5 " }, "4326"),
    { crs: "EPSG:4326", latitude: 39.5, longitude: 32.5 },
  );
  // The range checks are those of a transformation to another CRS.
  const refused = [
    [{ crs: 4326, latitude: 91, longitude: 0 }, "LATITUDE_OUT_OF_RANGE"],
    [{ crs: 4979, latitude: 0, longitude: 181, height: 0 }, "LONGITUDE_OUT_OF_RANGE"],
    [{ crs: 3857, easting: 20037509, northing: 0 }, "OUTSIDE_CRS_DOMAIN"],
    [{ crs: 32636, easting: -1, northing: 0 }, "GRID_COORDINATE_OUT_OF_RANGE"],
    [{ crs: 5041, easting: 2000000, northing: 9000000 }, "GRID_COORDINATE_OUT_OF_RANGE"],
  ];
  for (const [point, code] of refused) {
    assert.equal(thrown(() => transformPoint(point, point.crs)).code, code);
    if (point.crs !== 4326) assert.equal(thrown(() => transformPoint(point, 4326)).code, code);
  }
});

// Reading a grid coordinate allows for its rounding at 0° and 84°, writing one
// does not. transformCrs does both, and so refuses 0.5 mm beyond 84°N.
test("the same source and target refuse what transformCrs refuses", () => {
  const codes = new Set();
  for (const [crs, easting, northing] of [
    [32636, 500000, -5e-7], [32636, 500000, 0], [32736, 500000, 10000000.0000005], [32736, 500000, 10000000],
    [32636, 500000, 9328093.83056], [32636, 500000, 9328093.83106], [32636, 500000, 9328093.8326],
    [3857, 20037508.3427893, 0], [3857, 0, 20037508.3427893], [5042, 2000000, 5367737.1], [5042, 2000000, 5300000],
  ]) {
    const expected = thrown(() => transformCrs(crs, crs, easting, northing)).code;
    assert.equal(thrown(() => transformPoint({ crs, easting, northing }, crs)).code, expected, `${crs} ${easting} ${northing}`);
    codes.add(expected);
  }
  assert.deepEqual([...codes].sort(), ["GRID_COORDINATE_OUT_OF_RANGE", "OUTSIDE_UTM_DOMAIN", "accepted"]);
});

test("a missing or a foreign coordinate name is INVALID_ARGUMENT and the message names the right one", () => {
  const cases = [
    [{ crs: 4326, latitude: 39, longitude: 32, height: 900 }, /EPSG:4979/],
    [{ crs: 4326, x: 32, y: 39 }, /latitude and longitude/],
    [{ crs: 4326, latitude: 39 }, /longitude/],
    [{ crs: 4979, latitude: 39, longitude: 32 }, /height/],
    [{ crs: 4979, latitude: 39, longitude: 32, height: undefined }, /height/],
    [{ crs: 4978, latitude: 39, longitude: 32, height: 0 }, /x, y and z/],
    [{ crs: 4978, x: 1, y: 2 }, /z/],
    [{ crs: 32636, x: 500000, y: 4420370 }, /easting and northing/],
    [{ crs: 32636, easting: 500000, northing: 4420370, height: 900 }, /easting and northing/],
    [{ crs: 3857, latitude: 39, longitude: 32 }, /easting and northing/],
    [{ crs: 3857, easting: 1 }, /northing/],
    [{ crs: 4326 }, /latitude and longitude/],
  ];
  for (const [point, message] of cases) {
    const error = thrown(() => transformPoint(point, 4326));
    assert.equal(error.code, "INVALID_ARGUMENT", JSON.stringify(point));
    assert.match(error.message, message, JSON.stringify(point));
  }
  // Each name of another kind, in each kind.
  for (const code of ["EPSG:4326", "EPSG:4979", "EPSG:4978", "EPSG:3857"]) {
    const { axes } = getCrs(code);
    // 4,000 km on each ECEF axis is a point above the ground.
    const value = code === "EPSG:4978" ? 4000000 : 1;
    const point = { crs: code, ...Object.fromEntries(axes.map((axis) => [axis, value])) };
    assert.equal(thrown(() => transformPoint(point, 4326)).code, "accepted", code);
    for (const axis of AXES.filter((name) => !axes.includes(name))) {
      assert.equal(thrown(() => transformPoint({ ...point, [axis]: 0 }, 4326)).code, "INVALID_ARGUMENT", `${code} ${axis}`);
      assert.equal(thrown(() => transformPoint({ ...point, [axis]: undefined }, 4326)).code, "accepted", `${code} ${axis}`);
    }
  }
  // Anything else in the object is ignored and not copied.
  assert.deepEqual(transformPoint({ ...ankara, name: "Ankara", sourceKind: "point" }, 4326), ankara);
});

test("crs and target go through the spellings of normalizeEpsg", () => {
  const noCrs = { latitude: ankara.latitude, longitude: ankara.longitude };
  for (const point of [null, undefined, 4326, "39, 32", [39, 32], noCrs, { ...noCrs, crs: undefined }]) {
    assert.equal(thrown(() => transformPoint(point, 4326)).code, "INVALID_ARGUMENT", JSON.stringify(point));
  }
  for (const crs of [null, "", "WGS84", 4258, "EPSG:32661", {}, [4326]]) {
    assert.equal(thrown(() => transformPoint({ ...ankara, crs }, 4326)).code, "UNSUPPORTED_CRS", String(crs));
    assert.equal(thrown(() => transformPoint(ankara, crs)).code, "UNSUPPORTED_CRS", String(crs));
  }
  assert.equal(thrown(() => transformPoint(ankara)).code, "UNSUPPORTED_CRS");
  for (const target of ["EPSG:32636", "epsg:32636", "32636", 32636, " 32636 "]) {
    assert.equal(transformPoint(ankara, target).crs, "EPSG:32636");
  }
});

test("numbers go through the parsers of the positional functions", () => {
  const code = (point, target = 4326) => thrown(() => transformPoint(point, target)).code;
  assert.equal(code({ crs: 32636, easting: "500,000", northing: "4420370" }), "INVALID_NUMBER");
  assert.equal(code({ crs: 4979, latitude: 39, longitude: 32, height: "1,250" }), "INVALID_NUMBER");
  assert.equal(code({ crs: 4978, x: "1,000", y: 0, z: 0 }), "INVALID_NUMBER");
  for (const value of [null, "", NaN, Infinity, true, [1], "abc"]) {
    assert.equal(code({ crs: 4326, latitude: value, longitude: 0 }), "INVALID_NUMBER", String(value));
    assert.equal(code({ crs: 32636, easting: 500000, northing: value }), "INVALID_NUMBER", String(value));
    assert.equal(code({ crs: 4978, x: 1, y: value, z: 1 }), "INVALID_NUMBER", String(value));
  }
  assert.deepEqual(
    transformPoint({ crs: 32636, easting: "500000,5", northing: "4420370.25" }, 4326),
    transformPoint({ crs: 32636, easting: 500000.5, northing: 4420370.25 }, 4326),
  );
});

test("a position outside the target is refused as by transformCrs", () => {
  const cases = [
    [{ crs: 4326, latitude: 86, longitude: 0 }, 3857], [{ crs: 4326, latitude: -10, longitude: 33 }, 32636],
    [{ crs: 4326, latitude: 10, longitude: 33 }, 32736], [{ crs: 4326, latitude: 85, longitude: 33 }, 32636],
    [{ crs: 4326, latitude: 40, longitude: -120 }, 32636], [{ crs: 4326, latitude: 50, longitude: 0 }, 5041],
  ];
  for (const [point, target] of cases) {
    const expected = thrown(() => transformCrs(4326, target, point.longitude, point.latitude)).code;
    assert.match(expected, /^OUTSIDE_/);
    assert.equal(thrown(() => transformPoint(point, target)).code, expected);
    assert.equal(thrown(() => transformPoint({ ...point, crs: 4979, height: 0 }, target)).code, expected);
  }
});

test("the point given is not changed", () => {
  const frozen = Object.freeze({ ...ankara3d });
  transformPoint(frozen, 32636);
  assert.deepEqual(frozen, ankara3d);
});

// ECEF in kilometres, or 0, 0, 0 from a receiver without a fix, is a point deep
// inside the Earth. Without its height it would look like a place near a pole.
test("a point far below the ground is not written without its height", () => {
  const inKilometres = { crs: "EPSG:4978", x: 4114.477, y: 2657.676, z: 4072.917 };
  const noFix = { crs: "EPSG:4978", x: 0, y: 0, z: 0 };
  for (const point of [inKilometres, noFix, { ...ankara3d, height: -100000.001 }]) {
    for (const target of ["EPSG:4326", "EPSG:3857", "EPSG:32636", "EPSG:5041"]) {
      const error = thrown(() => transformPoint(point, target));
      assert.equal(error.code, "OUTSIDE_CRS_DOMAIN", `${JSON.stringify(point)} ${target}`);
      assert.match(error.message, /metres/);
    }
    assert.ok(transformPoint(point, "EPSG:4979").height < -100000);
  }
  // The limit itself, the deepest sea and a satellite pass.
  for (const height of [-100000, -10935, 35786000]) {
    assert.deepEqual(transformPoint({ ...ankara3d, height }, "EPSG:4326"), ankara);
  }
});

// { crs, ...utmUpsForward(point) } is the natural way to pass a UTM result on.
// With the code of another zone the place would move by 6 degrees.
test("zone and north of a UTM or UPS result must be those of the crs", () => {
  const places = [[39.93, 29.9], [39.93, 32.86], [-33.86, 151.2], [0, 179.9], [-0, -179.9], [84, 10], [-80.5, 0], [90, 0], [-90, 0]];
  const codes = SUPPORTED_CRS_CODES.filter((crs) => getCrs(crs).kind === "projected");
  assert.equal(codes.length, 123);
  for (const [latitude, longitude] of places) {
    const grid = utmUpsForward(latitude, longitude);
    const { easting, northing } = grid;
    const own = grid.zone === 0 ? (grid.north ? 5041 : 5042) : (grid.north ? 32600 : 32700) + grid.zone;
    for (const crs of codes) {
      const point = { crs, ...grid };
      if (crs === `EPSG:${own}`) {
        for (const spelled of [crs, own, String(own)]) {
          assert.deepEqual(transformPoint({ ...point, crs: spelled }, 4326), transformPoint({ crs, easting, northing }, 4326));
          assert.deepEqual(transformPoint({ ...point, crs: spelled }, crs), { crs, easting, northing });
        }
        continue;
      }
      // Also when nothing is computed.
      for (const target of [4326, crs]) assert.equal(thrown(() => transformPoint(point, target)).code, "INVALID_ARGUMENT", `${own} as ${crs}`);
    }
  }
});

test("zone and north are compared one by one, and the message names both sides", () => {
  const metres = { easting: 500000, northing: 4420370 };
  const message = (point) => thrown(() => transformPoint({ ...metres, ...point }, 4326)).message;
  assert.match(message({ crs: 32636, zone: 35, north: true }), /zone 35 north.*EPSG:32636 is zone 36 north/);
  assert.match(message({ crs: 32636, zone: 35 }), /zone 35,.*EPSG:32636 is zone 36 north/);
  assert.match(message({ crs: 32736, north: true }), /north,.*EPSG:32736 is zone 36 south/);
  assert.match(message({ crs: 5042, zone: 0, north: true }), /zone 0 north.*EPSG:5042 is zone 0 south/);
  assert.match(message({ crs: 3857, zone: 36, north: true }), /zone 36 north.*EPSG:3857/);
  assert.match(message({ crs: 3857, north: false }), /south.*EPSG:3857/);
  assert.match(message({ crs: 32636, zone: NaN }), /zone NaN/);
  // The coordinates are looked at first.
  assert.equal(thrown(() => transformPoint({ crs: 32636, zone: 35, easting: "a", northing: 1 }, 4326)).code, "INVALID_NUMBER");
});

test("a zone or north of another type, and one beside latitude or x, is not looked at", () => {
  const metres = { easting: 500000, northing: 4420370 };
  const plain = transformPoint({ crs: 32636, ...metres }, 4326);
  for (const other of [{ zone: "35S" }, { zone: "35", north: "N" }, { zone: null, north: null }, { zone: undefined, north: 1 }, { zone: 36 }, { north: true }]) {
    assert.deepEqual(transformPoint({ crs: 32636, ...metres, ...other }, 4326), plain, JSON.stringify(other));
  }
  const grid = { zone: 12, north: false };
  for (const point of [ankara, { ...ankara, crs: 4979, height: 900 }, { crs: 4978, x: 4114496, y: 2657639, z: 4072403 }]) {
    assert.deepEqual(transformPoint({ ...point, ...grid }, 4326), transformPoint(point, 4326));
  }
});
