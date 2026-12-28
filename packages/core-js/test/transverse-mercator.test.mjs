// The one transverse Mercator of this library (internal module), on ellipsoids
// and central scales other than those of UTM, and beyond the UTM grid: the far
// side of the Earth and the poles. The public functions have their own vectors.

import assert from "node:assert/strict";
import test from "node:test";
import { WGS84_DERIVED, ellipsoidConstants } from "../src/geodesy/core/ellipsoid.js";
import { transverseMercator } from "../src/geodesy/projections/transverse-mercator.js";
import { readCsv, readVectors } from "./support/vectors.mjs";

const close = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual}, expected ${expected}`);

// `echo "lat lon" | TransverseMercatorProj -l 0 -k 0.9996 -p 9` (GeographicLib
// 2.7): easting, northing, convergence, scale.
const WGS84_CASES = [
  [90, 20, 0, 9997964.943020998, 20, 0.9996],
  [-90, -35, 0, -9997964.943020998, 35, 0.9996],
  [10, 179, 109600.772514454, 18890351.296849597, 179.826334383051602, 0.999748640120359],
  [-10, -178.5, -164411.030652445, -18890143.616644569, 179.739468867117438, 0.999934491021045],
  [0, 170, 1118481.324164248, -19995929.886041999, -180, 1.015126808657285],
  [45, 0, 0, 4982950.400226554, 0, 0.9996],
  [45, 9, 709331.587384730, 5022507.492277570, 6.390461195256047, 1.005792657072435],
  [45, -30, -2359847.360033010, 5440824.092179873, -22.217320685500159, 1.068800689084862],
  [-20, 15, 1583030.922104120, -2283512.921525684, -5.238146279725982, 1.030733155515471],
];
// The same with `-l 33 -k 1 -e 6378388 1/297`.
const INTERNATIONAL_CASES = [
  [38, 40, 615226.230491337, 4230770.851550726, 4.323148372655466, 1.004662868803557],
  [41, -9, -3551779.227553527, 5486008.545586314, -30.604262876461345, 1.158954344542708],
];

test("easting, northing, convergence and scale agree with TransverseMercatorProj", () => {
  for (const [projection, meridian, cases] of [
    [transverseMercator(WGS84_DERIVED, 0.9996), 0, WGS84_CASES],
    [transverseMercator(ellipsoidConstants(6378388, 1 / 297), 1), 33, INTERNATIONAL_CASES],
  ]) {
    for (const [latitude, longitude, x, y, convergence, scale] of cases) {
      const label = `${latitude} ${longitude}`;
      const point = projection.forward(meridian, latitude, longitude);
      close(point.x, x, 1e-8, `${label} x`);
      close(point.y, y, 1e-8, `${label} y`);
      const factors = projection.factors(meridian, latitude, longitude);
      assert.deepEqual({ x: factors.x, y: factors.y }, point, `${label} position`);
      close(factors.convergence, convergence, 1e-11, `${label} convergence`);
      close(factors.scale, scale, 1e-13, `${label} scale`);
      const back = projection.inverse(meridian, x, y);
      close(back.latitude, latitude, 2e-13, `${label} latitude`);
      if (Math.abs(latitude) !== 90) close(back.longitude, longitude, 2e-13, `${label} longitude`);
    }
  }
});

test("both ellipsoids and both scales of contracts/turkiye-crs.csv agree with PROJ", () => {
  const parameters = new Map(
    readCsv(new URL("../../../contracts/turkiye-crs.csv", import.meta.url)).map((row) => [row.code, row]),
  );
  let count = 0;
  for (const row of readVectors("turkiye-tm.csv")) {
    if (row.direction !== "forward") continue;
    const crs = parameters.get(row.crs);
    const ellipsoid = ellipsoidConstants(Number(crs.semi_major_axis), 1 / Number(crs.inverse_flattening));
    const { x, y } = transverseMercator(ellipsoid, Number(crs.scale))
      .forward(Number(crs.central_meridian), Number(row.latitude), Number(row.longitude));
    const tolerance = Number(row.tolerance_metres);
    close(x + Number(crs.false_easting), Number(row.expected_easting), tolerance, row.id);
    close(y, Number(row.expected_northing), tolerance, row.id);
    count += 1;
  }
  assert.equal(count, 1779);
});
