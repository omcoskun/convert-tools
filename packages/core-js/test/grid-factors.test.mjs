// gridFactors: meridian convergence and point scale of UTM and UPS. Reference:
// GeographicLib 2.7 (GeoConvert -c, TransverseMercatorProj, ConicProj); see
// contracts/README.md.

import assert from "node:assert/strict";
import test from "node:test";
import { directGeodesic, fromUtmUps, gridFactors } from "@omcoskun/convert-tools";
import { upsForward, utmForward } from "../src/geodesy/projections/utm-ups.js";
import { readVectors } from "./support/vectors.mjs";

const ankara = { latitude: 39.933365, longitude: 32.859742 };
const rows = readVectors("grid-factors.csv");
const optionsOf = (row) => (row.zone === "" ? undefined : { zone: Number(row.zone) });
const codeOf = (run) => {
  try {
    run();
  } catch (error) {
    return error.code;
  }
  return "accepted";
};
// Angle between two directions: -180 and 180 are the same.
const turn = (first, second) => {
  const difference = Math.abs(first - second);
  return Math.min(difference, Math.abs(360 - difference));
};

test("convergence and scale agree with GeographicLib", () => {
  const worst = { convergence: 0, scale: 0 };
  const count = { standard: 0, utm: 0, ups: 0 };
  for (const row of rows) {
    const options = optionsOf(row);
    // As numbers and as text.
    const result = gridFactors({ latitude: Number(row.latitude), longitude: Number(row.longitude) }, options);
    if (!row.latitude.startsWith("-0")) assert.deepEqual(gridFactors(row, options), result, row.id);
    assert.deepEqual(Object.keys(result), ["zone", "north", "convergenceDegrees", "scale"]);
    assert.equal(result.zone, Number(row.expected_zone), row.id);
    assert.equal(result.north, row.expected_hemisphere === "N", row.id);
    assert.ok(Math.abs(result.convergenceDegrees) <= 180, row.id);
    assert.ok(!Object.is(result.convergenceDegrees, -0), row.id);
    const convergence = turn(result.convergenceDegrees, Number(row.expected_convergence_degrees));
    const scale = Math.abs(result.scale - Number(row.expected_scale));
    assert.ok(convergence <= Number(row.tolerance_convergence_degrees), `${row.id} convergence ${convergence}`);
    assert.ok(scale <= Number(row.tolerance_scale), `${row.id} scale ${scale}`);
    worst.convergence = Math.max(worst.convergence, convergence);
    worst.scale = Math.max(worst.scale, scale);
    count[row.zone === "" ? "standard" : row.zone === "0" ? "ups" : "utm"] += 1;
  }
  assert.ok(count.standard > 1500 && count.utm > 900 && count.ups > 150, JSON.stringify(count));
  // Far inside the limits of the contract; measured 5.1e-14 degrees and 1.4e-15.
  assert.ok(worst.convergence < 2e-13 && worst.scale < 5e-15, JSON.stringify(worst));
});

test("grid bearing = true bearing - convergence, and scale = grid length / true length", () => {
  const places = [
    [ankara, undefined], [{ latitude: 39.9, longitude: 31.5 }, 35], [{ latitude: -33.9, longitude: 18.4 }, undefined], [{ latitude: -33.9, longitude: 18.4 }, 33],
    [{ latitude: 87, longitude: -120 }, undefined], [{ latitude: -84, longitude: 100 }, undefined], [{ latitude: 82, longitude: 40 }, 0],
  ];
  for (const [point, zone] of places) {
    const project = ({ latitude, longitude }) => {
      const factors = gridFactors(point, { zone });
      return factors.zone === 0 ? upsForward(latitude, longitude) : utmForward(latitude, longitude, factors.zone);
    };
    const { convergenceDegrees, scale } = gridFactors(point, { zone });
    for (const bearing of [0, 77, 200, 305]) {
      // The point is the middle of the line, where a chord has its bearing.
      const [ahead, behind] = [0, 180].map((back) => project(directGeodesic(point, (bearing + back) % 360, 500)));
      const [east, north] = [ahead.easting - behind.easting, ahead.northing - behind.northing];
      const label = `${JSON.stringify(point)} ${zone} ${bearing}`;
      assert.ok(turn((Math.atan2(east, north) * 180) / Math.PI, bearing - convergenceDegrees) < 1e-6, label);
      assert.ok(Math.abs(Math.hypot(east, north) / 1000 - scale) < 1e-8, label);
    }
  }
});

test("a sheet of the 36th zone near Ankara", () => {
  // `echo "39.933365 32.859742" | GeoConvert -c -p 9`
  const { zone, north, convergenceDegrees, scale } = gridFactors(ankara);
  assert.deepEqual([zone, north], [36, true]);
  assert.ok(Math.abs(convergenceDegrees - -0.0900311933893) < 1e-12, String(convergenceDegrees));
  assert.ok(Math.abs(scale - 0.999601767985317) < 1e-14, String(scale));
});

test("on a central meridian the convergence is 0, never -0", () => {
  for (const latitude of [84 - 1e-9, 40, 0, -0, -40, -80]) {
    const { convergenceDegrees, scale } = gridFactors({ latitude, longitude: -123 });
    assert.ok(Object.is(convergenceDegrees, 0), String(latitude));
    assert.ok(Math.abs(scale - 0.9996) < 1e-15);
  }
  for (const latitude of [90, 85, -85, -90]) {
    assert.ok(Object.is(gridFactors({ latitude, longitude: 0 }).convergenceDegrees, 0), String(latitude));
    assert.ok(Object.is(gridFactors({ latitude, longitude: -0 }).convergenceDegrees, 0), String(latitude));
  }
  // At a pole grid north is the 0 or the 180 degree meridian.
  assert.deepEqual(gridFactors({ latitude: 90, longitude: 20 }), { zone: 0, north: true, convergenceDegrees: 20, scale: 0.994 });
  assert.deepEqual(gridFactors({ latitude: -90, longitude: 20 }), { zone: 0, north: false, convergenceDegrees: -20, scale: 0.994 });
});

test("the domain and the errors are those of the forward projection", () => {
  const latitudes = [-90, -80.001, -80, -60, -59.999, -0, 0, 1e-12, 45, 59.9, 60, 84, 84.0000001, 90];
  const seen = new Set();
  for (const latitude of latitudes) {
    for (const longitude of [-180, -177, 0, 3, 24, 33, 42, 100, 180]) {
      for (const zone of [0, 1, 31, 36, 60]) {
        const expected = codeOf(() => (zone === 0 ? upsForward(latitude, longitude) : utmForward(latitude, longitude, zone)));
        assert.equal(codeOf(() => gridFactors({ latitude, longitude }, { zone })), expected, `${latitude} ${longitude} ${zone}`);
        seen.add(expected);
      }
      assert.equal(codeOf(() => gridFactors({ latitude, longitude })), "accepted");
    }
  }
  assert.deepEqual([...seen].sort(), ["OUTSIDE_UPS_DOMAIN", "OUTSIDE_UTM_DOMAIN", "accepted"]);
});

test("wrong arguments are refused", () => {
  for (const [expected, ...args] of [
    ["INVALID_ARGUMENT"], ["INVALID_ARGUMENT", null], ["INVALID_ARGUMENT", 39, 32], ["INVALID_ARGUMENT", [39, 32]], ["INVALID_ARGUMENT", "39 32"],
    ["INVALID_ARGUMENT", { latitude: 39 }], ["INVALID_ARGUMENT", { longitude: 39 }],
    ["INVALID_ARGUMENT", ankara, 36], ["INVALID_ARGUMENT", ankara, null], ["INVALID_ARGUMENT", ankara, "36"],
    ["INVALID_ARGUMENT", ankara, { Zone: 36 }], ["INVALID_ARGUMENT", ankara, {}, 5],
    ["INVALID_ZONE", ankara, { zone: 61 }], ["INVALID_ZONE", ankara, { zone: -1 }], ["INVALID_ZONE", ankara, { zone: 36.5 }],
    ["INVALID_ZONE", ankara, { zone: "36" }], ["INVALID_ZONE", ankara, { zone: null }], ["INVALID_ZONE", ankara, { zone: NaN }],
    // As the forward projection: the latitude is checked before the zone.
    ["OUTSIDE_UTM_DOMAIN", { latitude: 89, longitude: 0 }, { zone: 61 }],
    ["INVALID_NUMBER", { latitude: "x", longitude: 0 }],
    ["LATITUDE_OUT_OF_RANGE", { latitude: 91, longitude: 0 }], ["LATITUDE_OUT_OF_RANGE", { latitude: null, longitude: 0 }],
    ["LONGITUDE_OUT_OF_RANGE", { latitude: 1, longitude: 181 }],
    ["OUTSIDE_UPS_DOMAIN", ankara, { zone: 0 }], ["OUTSIDE_UTM_DOMAIN", ankara, { zone: 1 }],
  ]) {
    assert.equal(codeOf(() => gridFactors(...args)), expected, JSON.stringify(args));
  }
  assert.deepEqual(gridFactors(ankara, { zone: undefined }), gridFactors(ankara));
  assert.deepEqual(gridFactors(ankara, undefined), gridFactors(ankara));
});

test("a point from fromUtmUps is taken in its standard zone unless a zone is asked for", () => {
  const point = fromUtmUps(35, "N", 850000, 4430000); // 31.1 E: in zone 36
  assert.equal(gridFactors(point).zone, 36);
  assert.equal(gridFactors(point, { zone: point.sourceGrid.zone }).zone, 35);
});
