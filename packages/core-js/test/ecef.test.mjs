// Checks the WGS 84 geodetic/ECEF conversions against CartConvert 2.7 and
// exercises the reverse transformation on 10,000 seeded round trips.

import assert from "node:assert/strict";
import test from "node:test";
import {
  ecefToGeodetic,
  geodeticToEcef,
} from "@omcoskun/convert-tools/geodesy";
import {
  MaxError,
  angularDifference,
  readVectors,
} from "./support/vectors.mjs";

const HEADER = [
  "id", "direction", "latitude", "longitude", "height", "x", "y", "z",
  "expected_x", "expected_y", "expected_z",
  "expected_latitude", "expected_longitude", "expected_height",
  "tolerance_x_metres", "tolerance_y_metres", "tolerance_z_metres",
  "tolerance_latitude_degrees", "tolerance_longitude_degrees",
  "tolerance_height_metres",
];

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("geodetic -> ECEF matches CartConvert within 1e-8 m per component", (t) => {
  const rows = readVectors("ecef.csv", HEADER).filter((row) => row.direction === "forward");
  const failures = [];
  const error = new MaxError("ECEF forward", "m");
  for (const row of rows) {
    let result;
    try {
      result = geodeticToEcef(row.latitude, row.longitude, row.height);
    } catch (errorThrown) {
      failures.push(`${row.id}: threw ${errorThrown.message}`);
      continue;
    }
    const differences = [
      Math.abs(result.x - Number(row.expected_x)),
      Math.abs(result.y - Number(row.expected_y)),
      Math.abs(result.z - Number(row.expected_z)),
    ];
    const worst = Math.max(...differences);
    error.add(worst, row.id);
    const tolerance = Math.max(
      Number(row.tolerance_x_metres),
      Number(row.tolerance_y_metres),
      Number(row.tolerance_z_metres),
    );
    if (!(worst <= tolerance)) {
      failures.push(`${row.id}: off by ${worst} m (${result.x}, ${result.y}, ${result.z})`);
    }
  }
  error.report(t);
  assert.deepEqual(failures, [], failures.slice(0, 15).join("\n"));
});

test("ECEF -> geodetic matches CartConvert within 1e-11 deg and 1e-8 m", (t) => {
  const rows = readVectors("ecef.csv", HEADER).filter((row) => row.direction === "reverse");
  const failures = [];
  const latitudeError = new MaxError("ECEF reverse latitude", "deg");
  const longitudeError = new MaxError("ECEF reverse longitude", "deg");
  const heightError = new MaxError("ECEF reverse height", "m");
  for (const row of rows) {
    let result;
    try {
      result = ecefToGeodetic(row.x, row.y, row.z);
    } catch (errorThrown) {
      failures.push(`${row.id}: threw ${errorThrown.message}`);
      continue;
    }
    const latitudeDifference = Math.abs(result.latitude - Number(row.expected_latitude));
    const heightDifference = Math.abs(result.height - Number(row.expected_height));
    latitudeError.add(latitudeDifference, row.id);
    heightError.add(heightDifference, row.id);
    if (!(latitudeDifference <= Number(row.tolerance_latitude_degrees))) {
      failures.push(`${row.id}: latitude off by ${latitudeDifference} deg`);
    }
    if (!(heightDifference <= Number(row.tolerance_height_metres))) {
      failures.push(`${row.id}: height off by ${heightDifference} m`);
    }
    // Longitude is undefined on the rotation axis (x = y = 0).
    if (Number(row.x) !== 0 || Number(row.y) !== 0) {
      const longitudeDifference = angularDifference(result.longitude, Number(row.expected_longitude));
      longitudeError.add(longitudeDifference, row.id);
      if (!(longitudeDifference <= Number(row.tolerance_longitude_degrees))) {
        failures.push(`${row.id}: longitude off by ${longitudeDifference} deg`);
      }
    }
  }
  latitudeError.report(t);
  longitudeError.report(t);
  heightError.report(t);
  assert.deepEqual(failures, [], failures.slice(0, 15).join("\n"));
});

test("reverse(forward(p)) returns p on 10,000 seeded points", (t) => {
  const random = mulberry32(0xecef);
  const uniform = (min, max) => min + random() * (max - min);
  const latitudeError = new MaxError("round-trip latitude", "deg");
  const longitudeError = new MaxError("round-trip longitude", "deg");
  const heightError = new MaxError("round-trip height", "m");
  const failures = [];
  for (let index = 0; index < 10000; index += 1) {
    const latitude = (Math.asin(uniform(-1, 1)) * 180) / Math.PI;
    const longitude = uniform(-180, 180);
    const height = uniform(-10000, 100000);
    const ecef = geodeticToEcef(latitude, longitude, height);
    const restored = ecefToGeodetic(ecef.x, ecef.y, ecef.z);
    const latitudeDifference = Math.abs(restored.latitude - latitude);
    const longitudeDifference = angularDifference(restored.longitude, longitude);
    const heightDifference = Math.abs(restored.height - height);
    latitudeError.add(latitudeDifference, `point-${index}`);
    longitudeError.add(longitudeDifference, `point-${index}`);
    heightError.add(heightDifference, `point-${index}`);
    if (!(latitudeDifference <= 1e-11) || !(longitudeDifference <= 1e-11) || !(heightDifference <= 1e-8)) {
      failures.push(
        `point-${index}: ${latitudeDifference} deg, ${longitudeDifference} deg, ${heightDifference} m`,
      );
    }
  }
  latitudeError.report(t);
  longitudeError.report(t);
  heightError.report(t);
  assert.deepEqual(failures, [], failures.slice(0, 15).join("\n"));
});

test("a subnormal x does not underflow the axis distance", () => {
  // CartConvert cannot parse 5e-324, so this branch is checked directly.
  const result = ecefToGeodetic(5e-324, 0, 1);
  assert.equal(result.latitude, 90);
  assert.equal(result.longitude, 0);
  assert.ok(Math.abs(result.height - (1 - 6356752.314245179)) <= 1e-9);
});

test("the poles, equator and centre use exact zeros", () => {
  const north = geodeticToEcef(90, 0, 0);
  assert.equal(north.x, 0);
  assert.equal(north.y, 0);
  assert.equal(north.z, 6356752.314245179);
  const south = geodeticToEcef(-90, 0, 0);
  assert.equal(south.x, 0);
  assert.equal(south.y, 0);
  assert.equal(south.z, -6356752.314245179);
  const equator = geodeticToEcef(0, 0, 0);
  assert.equal(equator.x, 6378137);
  assert.equal(equator.y, 0);
  assert.equal(equator.z, 0);
  assert.deepEqual(ecefToGeodetic(0, 0, 0), {
    latitude: 90,
    longitude: 0,
    height: -6356752.314245179,
  });
});
