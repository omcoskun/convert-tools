// Local east-north-up and north-east-down coordinates. Reference: GeographicLib
// 2.7 (CartConvert -l); see contracts/README.md.

import assert from "node:assert/strict";
import test from "node:test";
import { createLocalFrame, ecefToGeodetic, geodeticToEcef, transformPoint } from "@omcoskun/convert-tools";
import { transformTurkiyePoint } from "@omcoskun/convert-tools/turkiye";
import { readVectors } from "./support/vectors.mjs";

const ankara = { latitude: 39.933365, longitude: 32.859742, height: 938.25 };
const target = { latitude: 40.1, longitude: 33.2, height: 1500 };
const rows = readVectors("local-frame.csv");
const codeOf = (run) => {
  try {
    run();
  } catch (error) {
    return error.code;
  }
  return "accepted";
};
const frameOf = (row) =>
  createLocalFrame({ latitude: row.origin_latitude, longitude: row.origin_longitude, height: row.origin_height });

/** Distance in metres between two geodetic points, also at a pole. */
function apart(first, second) {
  const north = (first.latitude - second.latitude) * 111700;
  const turn = ((first.longitude - second.longitude + 540) % 360) - 180;
  const east = turn * 111700 * Math.cos((second.latitude * Math.PI) / 180);
  return Math.hypot(east, north, first.height - second.height);
}

test("toEnu and fromEnu agree with GeographicLib", () => {
  const count = { forward: 0, inverse: 0 };
  for (const row of rows) {
    const frame = frameOf(row);
    const tolerance = Number(row.tolerance_metres);
    count[row.direction] += 1;
    if (row.direction === "forward") {
      const result = frame.toEnu({ latitude: row.latitude, longitude: Number(row.longitude), height: row.height });
      assert.deepEqual(Object.keys(result), ["east", "north", "up"]);
      for (const axis of ["east", "north", "up"]) {
        const difference = Math.abs(result[axis] - Number(row[`expected_${axis}`]));
        assert.ok(difference <= tolerance, `${row.id} ${axis}: ${difference}`);
      }
    } else {
      const result = frame.fromEnu({ east: row.east, north: Number(row.north), up: row.up });
      assert.deepEqual(Object.keys(result), ["latitude", "longitude", "height"]);
      const difference = apart(result, {
        latitude: Number(row.expected_latitude), longitude: Number(row.expected_longitude), height: Number(row.expected_height),
      });
      assert.ok(difference <= tolerance, `${row.id}: ${difference}`);
    }
  }
  assert.ok(count.forward > 1000 && count.inverse > 1000, JSON.stringify(count));
});

test("NED is ENU in another order with down = -up, bit for bit", () => {
  for (const row of rows.filter((_, index) => index % 10 === 0)) {
    const frame = frameOf(row);
    if (row.direction === "forward") {
      const { east, north, up } = frame.toEnu(row);
      const ned = frame.toNed(row);
      assert.deepEqual(ned, { north, east, down: 0 - up }, row.id);
      assert.deepEqual(Object.keys(ned), ["north", "east", "down"]);
      assert.deepEqual(frame.fromNed(ned), frame.fromEnu({ east, north, up }), row.id);
      assert.deepEqual(frame.nedToEcef(ned), frame.enuToEcef({ east, north, up }), row.id);
    } else {
      const { east, north } = row;
      assert.deepEqual(frame.fromNed({ north, east, down: -Number(row.up) }), frame.fromEnu(row), row.id);
    }
  }
});

test("the ECEF methods are the same frame without the ellipsoid", () => {
  const frame = createLocalFrame(ankara);
  const cartesian = geodeticToEcef(target);
  assert.deepEqual(frame.ecefToEnu(cartesian), frame.toEnu(target));
  assert.deepEqual(frame.ecefToNed(cartesian), frame.toNed(target));
  const enu = frame.toEnu(target);
  const back = frame.enuToEcef(enu);
  assert.deepEqual(Object.keys(back), ["x", "y", "z"]);
  assert.deepEqual(frame.fromEnu(enu), ecefToGeodetic(back.x, back.y, back.z));
  // A rotation: the straight-line distance stays.
  const origin = geodeticToEcef(ankara);
  const chord = Math.hypot(cartesian.x - origin.x, cartesian.y - origin.y, cartesian.z - origin.z);
  assert.ok(Math.abs(Math.hypot(enu.east, enu.north, enu.up) - chord) < 1e-8);
  // `echo "4114477 2657675 4072917" | cct -d 9 +proj=topocentric +ellps=WGS84
  // +lon_0=32.859742 +lat_0=39.933365 +h_0=938.25`
  const near = frame.ecefToEnu({ x: "4114477", y: 2657675, z: 4072917 });
  for (const [axis, expected] of [["east", -0.4278369667], ["north", 0.1475355563], ["up", -0.6369935136]]) {
    assert.ok(Math.abs(near[axis] - expected) < 5e-9, `${axis} ${near[axis]}`);
  }
});

test("the origin is 0, 0, 0 and never -0", () => {
  for (const latitude of [90, 40, 0, -40, -90]) {
    for (const longitude of [-180, -120, 0, 33, 120, 180]) {
      const origin = { latitude, longitude, height: 100 };
      const frame = createLocalFrame(origin);
      const label = `${latitude} ${longitude}`;
      const zero = (value) => Object.values(value).every((number) => Object.is(number, 0));
      assert.ok(zero(frame.toEnu(origin)), label);
      assert.ok(zero(frame.toNed(origin)), label);
      const { x, y, z } = geodeticToEcef(origin);
      const back = frame.enuToEcef({ east: 0, north: 0, up: 0 });
      assert.ok(back.x === x && back.y === y && back.z === z, label);
    }
  }
});

test("the axes point east, north and up", () => {
  const frame = createLocalFrame({ latitude: 0, longitude: 0, height: 0 });
  assert.deepEqual(frame.ecefToEnu({ x: 6378137 + 3, y: 1, z: 2 }), { east: 1, north: 2, up: 3 });
  assert.deepEqual(frame.ecefToNed({ x: 6378137 + 3, y: 1, z: 2 }), { north: 2, east: 1, down: -3 });
  // At the north pole the longitude of the origin gives the directions.
  const pole = createLocalFrame({ latitude: 90, longitude: 0, height: 0 });
  assert.deepEqual(pole.enuToEcef({ east: 1, north: 0, up: 0 }).y, 1);
  assert.deepEqual(pole.enuToEcef({ east: 0, north: 1, up: 0 }).x, -1);
});

test("the frame is frozen and its methods work without it", () => {
  const input = { ...ankara };
  const frame = createLocalFrame(input);
  input.latitude = 0;
  assert.deepEqual(frame.origin, ankara);
  assert.ok(Object.isFrozen(frame) && Object.isFrozen(frame.origin));
  assert.deepEqual(Object.keys(frame), [
    "origin", "toEnu", "fromEnu", "toNed", "fromNed", "ecefToEnu", "enuToEcef", "ecefToNed", "nedToEcef",
  ]);
  const { toEnu, fromEnu } = frame;
  // Array.map passes an index and the array after the point.
  assert.deepEqual([target, ankara].map(toEnu), [frame.toEnu(target), frame.toEnu(ankara)]);
  assert.deepEqual([frame.toEnu(target)].map(fromEnu), [frame.fromEnu(frame.toEnu(target))]);
  assert.deepEqual(frame.toEnu(target), frame.toEnu({ latitude: "40.1", longitude: "33.2", height: "1500" }));
});

test("wrong arguments are refused", () => {
  const frame = createLocalFrame(ankara);
  const enu = { east: 1, north: 2, up: 3 };
  const ned = { north: 2, east: 1, down: -3 };
  for (const [expected, call] of [
    ["INVALID_ARGUMENT", () => createLocalFrame()],
    ["INVALID_ARGUMENT", () => createLocalFrame(null)],
    ["INVALID_ARGUMENT", () => createLocalFrame(39.9, 32.8)],
    ["INVALID_ARGUMENT", () => createLocalFrame([39.9, 32.8, 0])],
    ["INVALID_ARGUMENT", () => createLocalFrame({ latitude: 39.9 })],
    ["INVALID_ARGUMENT", () => createLocalFrame({ latitude: 39.9, longitude: 32.8, height: 0 }, 938)],
    ["LATITUDE_OUT_OF_RANGE", () => createLocalFrame({ latitude: 91, longitude: 0, height: 0 })],
    ["LONGITUDE_OUT_OF_RANGE", () => createLocalFrame({ latitude: 0, longitude: 181, height: 0 })],
    ["INVALID_NUMBER", () => createLocalFrame({ latitude: 0, longitude: 0, height: "500,000" })],
    ["INVALID_NUMBER", () => createLocalFrame({ latitude: 0, longitude: 0, height: null })],
    ["INVALID_NUMBER", () => createLocalFrame({ latitude: NaN, longitude: 0, height: 0 })],
    ["INVALID_ARGUMENT", () => frame.toEnu(40, 33)],
    ["INVALID_ARGUMENT", () => frame.toEnu({ latitude: 40 })],
    ["INVALID_ARGUMENT", () => frame.toNed(geodeticToEcef(target))],
    ["LATITUDE_OUT_OF_RANGE", () => frame.toEnu({ latitude: 91, longitude: 0, height: 0 })],
    ["INVALID_NUMBER", () => frame.toNed({ latitude: 1, longitude: 0, height: Infinity })],
    ["INVALID_ARGUMENT", () => frame.fromEnu(1, 2, 3)],
    ["INVALID_ARGUMENT", () => frame.fromEnu({ east: 1, north: 2 })],
    ["INVALID_ARGUMENT", () => frame.fromEnu(ned)],
    ["INVALID_ARGUMENT", () => frame.fromEnu({ ...enu, down: -3 })],
    ["INVALID_ARGUMENT", () => frame.fromNed(enu)],
    ["INVALID_ARGUMENT", () => frame.fromNed({ ...ned, up: 3 })],
    ["INVALID_ARGUMENT", () => frame.enuToEcef(ned)],
    ["INVALID_ARGUMENT", () => frame.nedToEcef(enu)],
    ["INVALID_NUMBER", () => frame.fromEnu({ ...enu, up: "a" })],
    ["INVALID_NUMBER", () => frame.fromEnu({ ...enu, east: "500,000" })],
    ["INVALID_NUMBER", () => frame.fromEnu({ ...enu, east: Infinity })],
    ["INVALID_ARGUMENT", () => frame.ecefToEnu(1, 2, 3)],
    ["INVALID_ARGUMENT", () => frame.ecefToEnu({ x: 1, y: 2 })],
    ["INVALID_ARGUMENT", () => frame.ecefToNed(enu)],
    ["INVALID_NUMBER", () => frame.ecefToEnu({ x: 1, y: 2, z: null })],
  ]) {
    assert.equal(codeOf(call), expected, String(call));
  }
  // The message names what is wrong.
  assert.throws(() => frame.fromEnu(ned), /east, north and up.*down/);
  assert.throws(() => frame.ecefToEnu({ x: 1, y: 2 }), /z is missing/);
});

// A height that is missing or has another name would put "up" wrong by the
// whole height of the place.
test("a position without height is refused", () => {
  const place = { latitude: 39.933365, longitude: 32.859742 };
  const frame = createLocalFrame({ ...place, height: 938.25 });
  for (const point of [place, { ...place, altitude: 938.25 }, { ...place, height: undefined }]) {
    for (const call of [createLocalFrame, frame.toEnu, frame.toNed]) {
      assert.throws(() => call(point), (error) => error.code === "INVALID_ARGUMENT" && /height/.test(error.message));
    }
  }
});

test("a sum too large for a number is refused in both directions", () => {
  const frame = createLocalFrame({ latitude: 39.933365, longitude: 32.859742, height: 938.25 });
  const huge = Number.MAX_VALUE;
  assert.throws(() => frame.ecefToEnu({ x: huge, y: 0, z: 1e308 }), { code: "INVALID_NUMBER" });
  assert.throws(() => frame.enuToEcef({ east: -huge, north: -huge, up: huge }), { code: "INVALID_NUMBER" });
});

// transformPoint and transformTurkiyePoint write crs beside x, y and z.
test("x, y and z of another CRS than EPSG:4978 are refused", () => {
  const frame = createLocalFrame(ankara);
  const position = geodeticToEcef(target);
  for (const call of [frame.ecefToEnu, frame.ecefToNed]) {
    for (const crs of ["EPSG:4978", "4978", 4978, " epsg:4978 ", undefined]) {
      assert.deepEqual(call({ crs, ...position }), call(position), String(crs));
    }
    assert.deepEqual(call(transformPoint({ crs: 4979, ...target }, 4978)), call(position));
    for (const crs of ["EPSG:4230", 4326, "EPSG:4979", "nonsense", "", null, {}]) {
      assert.equal(codeOf(() => call({ crs, ...position })), "UNSUPPORTED_CRS", String(crs));
    }
    const turef = transformTurkiyePoint({ crs: 5251, ...target }, 5250);
    assert.throws(() => call(turef), (error) => error.code === "UNSUPPORTED_CRS" && /EPSG:4978.*EPSG:5250/.test(error.message));
  }
  assert.equal(codeOf(() => frame.toEnu({ crs: 5251, ...target })), "UNSUPPORTED_CRS");
});
