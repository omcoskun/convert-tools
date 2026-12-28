import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import test from "node:test";

import {
  cartesianToTriaxial,
  directGeodesic,
  directTriaxialGeodesic,
  inverseGeodesic,
  inverseTriaxialGeodesic,
  triaxialToCartesian,
} from "../src/index.js";
import { angle, createTriaxialModel } from "../src/geodesy/triaxial/ellipsoid3.js";
import { solveTriaxialInverse } from "../src/geodesy/triaxial/geodesic3.js";

const VECTOR_DIR = new URL("../../../contracts/test-vectors/", import.meta.url);
const CAYLEY = { a: Math.SQRT2, b: 1, c: Math.SQRT1_2 };
const EARTH3 = { a: 6378172, b: 6378102, c: 6356752 };
const MILD = { a: 1.2, b: 1.1, c: 1 };

function readVectors(name) {
  const [header, ...lines] = readFileSync(new URL(name, VECTOR_DIR), "utf8").trim().split("\n");
  const keys = header.split(",");
  return lines.map((line) => Object.fromEntries(line.split(",").map((value, index) => [keys[index], value])));
}

/** Absolute difference of two headings in radians. */
function headingDifference(x, y) {
  const degrees = ((((Number(x) - Number(y)) % 360) + 540) % 360) - 180;
  return (Math.abs(degrees) * Math.PI) / 180;
}

function cartesianDistance(p, q) {
  return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
}

function pointsOn(count, seed) {
  let state = seed;
  const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const points = [];
  for (let i = 0; i < count; i += 1) {
    points.push({ beta: (Math.asin(2 * next() - 1) * 180) / Math.PI, omega: 360 * next() - 180 });
  }
  return points;
}

test("triaxial inverse matches Geod3Solve (contracts/test-vectors/triaxial-inverse.csv)", () => {
  const rows = readVectors("triaxial-inverse.csv");
  assert.equal(rows.length, 70);
  for (const row of rows) {
    const options = { ellipsoid: { a: Number(row.a), b: Number(row.b), c: Number(row.c) } };
    const result = inverseTriaxialGeodesic({ beta: row.bet1, omega: row.omg1 }, { beta: row.bet2, omega: row.omg2 }, options);
    const tolerance = Number(row.tolerance);
    const m12 = Math.abs(result.reducedLength);
    assert.ok(Math.abs(result.distance - Number(row.expected_s12)) <= tolerance, `${row.id}: distance ${result.distance}`);
    assert.ok(headingDifference(result.initialAzimuthDegrees, row.expected_alp1) * m12 <= tolerance, `${row.id}: alp1`);
    assert.ok(headingDifference(result.finalAzimuthDegrees, row.expected_alp2) * m12 <= tolerance, `${row.id}: alp2`);
  }
});

test("inverse finds the shortest geodesic in near-conjugate cases", () => {
  const rows = readVectors("triaxial-shortest.csv");
  for (const row of rows) {
    const options = { ellipsoid: { a: Number(row.a), b: Number(row.b), c: Number(row.c) } };
    const result = inverseTriaxialGeodesic({ beta: row.bet1, omega: row.omg1 }, { beta: row.bet2, omega: row.omg2 }, options);
    assert.ok(result.distance - Number(row.expected_s12) <= 1e-13, `${row.id}: distance ${result.distance}`);
  }
});

test("inverse finds the shortest geodesic near a caustic (contracts/test-vectors/triaxial-caustic.csv)", () => {
  const rows = readVectors("triaxial-caustic.csv");
  assert.equal(rows.length, 16);
  for (const row of rows) {
    const options = { ellipsoid: { a: Number(row.a), b: Number(row.b), c: Number(row.c) } };
    const result = inverseTriaxialGeodesic({ beta: row.bet1, omega: row.omg1 }, { beta: row.bet2, omega: row.omg2 }, options);
    const tolerance = Number(row.tolerance);
    const m12 = Math.abs(result.reducedLength);
    assert.ok(Math.abs(result.distance - Number(row.expected_s12)) <= tolerance, `${row.id}: distance ${result.distance}`);
    assert.ok(headingDifference(result.initialAzimuthDegrees, row.expected_alp1) * m12 <= tolerance, `${row.id}: alp1`);
    assert.ok(headingDifference(result.finalAzimuthDegrees, row.expected_alp2) * m12 <= tolerance, `${row.id}: alp2`);
  }
});

test("inverse finds both shortest geodesics on the cut locus (contracts/test-vectors/triaxial-cut-locus.csv)", () => {
  const rows = readVectors("triaxial-cut-locus.csv");
  assert.equal(rows.length, 32);
  for (const row of rows) {
    const options = { ellipsoid: { a: Number(row.a), b: Number(row.b), c: Number(row.c) } };
    const result = inverseTriaxialGeodesic({ beta: row.bet1, omega: row.omg1 }, { beta: row.bet2, omega: row.omg2 }, options);
    const tolerance = Number(row.tolerance);
    const m12 = Math.abs(result.reducedLength);
    const alp1 = Number(row.expected_alp1);
    const alp2 = Number(row.expected_alp2);
    const matches = (a1, a2) =>
      headingDifference(result.initialAzimuthDegrees, a1) * m12 <= tolerance &&
      headingDifference(result.finalAzimuthDegrees, a2) * m12 <= tolerance;
    assert.ok(Math.abs(result.distance - Number(row.expected_s12)) <= tolerance, `${row.id}: distance ${result.distance}`);
    // The other shortest line leaves with heading 180 - alp1.
    assert.ok(matches(alp1, alp2) || matches(180 - alp1, 180 - alp2), `${row.id}: alp1 ${result.initialAzimuthDegrees}`);
    assert.equal(result.ambiguous, true, `${row.id}: ambiguous`);
  }
});

test("triaxial inverse matches Geod3Solve conventions on symmetric and umbilical pairs", () => {
  const rows = readVectors("triaxial-conventions.csv");
  const degree = (1e-7 * Math.PI) / 180;
  for (const row of rows) {
    const options = { ellipsoid: { a: Number(row.a), b: Number(row.b), c: Number(row.c) } };
    const result = inverseTriaxialGeodesic({ beta: row.bet1, omega: row.omg1 }, { beta: row.bet2, omega: row.omg2 }, options);
    assert.ok(
      Math.abs(result.distance - Number(row.expected_s12)) <= 1e-13 * Number(row.b),
      `${row.id}: distance ${result.distance} ${row.expected_s12}`,
    );
    assert.ok(
      headingDifference(result.initialAzimuthDegrees, row.expected_alp1) <= degree,
      `${row.id}: alp1 ${result.initialAzimuthDegrees} ${row.expected_alp1}`,
    );
    assert.ok(
      headingDifference(result.finalAzimuthDegrees, row.expected_alp2) <= degree,
      `${row.id}: alp2 ${result.finalAzimuthDegrees} ${row.expected_alp2}`,
    );
    assert.equal(result.ambiguous, row.ambiguous === "1", `${row.id}: ambiguous`);
  }
});

test("umbilical inverse distance agrees with Geod3Solve to 5e-14", () => {
  const rows = readVectors("triaxial-umbilic-far.csv");
  let worst = 0;
  let worstId = "";
  for (const row of rows) {
    const options = { ellipsoid: { a: Number(row.a), b: Number(row.b), c: Number(row.c) } };
    const result = inverseTriaxialGeodesic({ beta: row.bet1, omega: row.omg1 }, { beta: row.bet2, omega: row.omg2 }, options);
    const miss = Math.abs(result.distance - Number(row.expected_s12));
    if (miss > worst) {
      worst = miss;
      worstId = row.id;
    }
  }
  assert.ok(worst <= 5e-14, `umbilic-far distance: max ${worst.toExponential(3)} at ${worstId} over ${rows.length} rows`);
});

test("antipodal umbilics are reported as ambiguous", () => {
  const options = { ellipsoid: CAYLEY };
  for (const [start, end] of [
    [{ beta: 90, omega: 0 }, { beta: -90, omega: 180 }],
    [{ beta: -90, omega: 180 }, { beta: 90, omega: 0 }],
  ]) {
    const result = inverseTriaxialGeodesic(start, end, options);
    assert.equal(result.ambiguous, true, `${JSON.stringify(start)}: ambiguous`);
    const reached = directTriaxialGeodesic(start, result.initialAzimuthDegrees, result.distance, options);
    assert.ok(
      cartesianDistance(triaxialToCartesian(reached, options), triaxialToCartesian(end, options)) <= 1e-12,
      `${JSON.stringify(start)}: closure`,
    );
  }
});

test("a generic pair is not ambiguous", () => {
  const result = inverseTriaxialGeodesic({ beta: 30, omega: 40 }, { beta: -20, omega: 100 }, { ellipsoid: CAYLEY });
  assert.equal(result.ambiguous, false);
});

test("inverse still solves coincident points and exact antipodes", () => {
  const options = { ellipsoid: CAYLEY };
  const same = inverseTriaxialGeodesic({ beta: 30, omega: 40 }, { beta: 30, omega: 40 }, options);
  assert.equal(same.distance, 0);
  const result = inverseTriaxialGeodesic({ beta: 30, omega: 40 }, { beta: -30, omega: -140 }, options);
  const oracle = solveTriaxialInverse(createTriaxialModel(CAYLEY), angle(30), angle(40), angle(-30), angle(-140), {
    rays: 1440,
    refineRays: 0,
  });
  assert.ok(oracle !== null);
  assert.ok(Math.abs(result.distance - oracle.s12) <= 1e-13, `distance ${result.distance} ${oracle.s12}`);
});

test("triaxial direct matches Geod3Solve (contracts/test-vectors/triaxial-direct.csv)", () => {
  const rows = readVectors("triaxial-direct.csv");
  assert.equal(rows.length, 80);
  for (const row of rows) {
    const options = { ellipsoid: { a: Number(row.a), b: Number(row.b), c: Number(row.c) } };
    const result = directTriaxialGeodesic({ beta: row.bet1, omega: row.omg1 }, row.alp1, row.s12, options);
    const tolerance = Number(row.tolerance);
    const reached = triaxialToCartesian({ beta: result.beta, omega: result.omega }, options);
    const expected = triaxialToCartesian({ beta: row.expected_bet2, omega: row.expected_omg2 }, options);
    assert.ok(cartesianDistance(reached, expected) <= tolerance, `${row.id}: position`);
    assert.ok(headingDifference(result.finalAzimuthDegrees, row.expected_alp2) * Number(row.b) <= tolerance, `${row.id}: alp2`);
  }
});

test("direct position agrees with Geod3Solve to 5e-14", () => {
  const rows = readVectors("triaxial-direct-accuracy.csv");
  assert.equal(rows.length, 500);
  let worst = 0;
  let worstId = "";
  for (const row of rows) {
    const options = { ellipsoid: { a: Number(row.a), b: Number(row.b), c: Number(row.c) } };
    const result = directTriaxialGeodesic({ beta: row.bet1, omega: row.omg1 }, row.alp1, row.s12, options);
    const reached = triaxialToCartesian({ beta: result.beta, omega: result.omega }, options);
    const expected = triaxialToCartesian({ beta: row.expected_bet2, omega: row.expected_omg2 }, options);
    const miss = cartesianDistance(reached, expected);
    if (miss > worst) {
      worst = miss;
      worstId = row.id;
    }
  }
  assert.ok(worst <= 5e-14, `direct position: max ${worst.toExponential(3)} at ${worstId} over ${rows.length} rows`);
  console.log(`direct position: max ${worst.toExponential(3)} b over ${rows.length} rows`);
});

test("triaxial inverse is symmetric and its line closes on point 2", () => {
  for (const ellipsoid of [CAYLEY, EARTH3, MILD]) {
    const options = { ellipsoid };
    const points = pointsOn(8, 1234);
    for (let i = 0; i + 1 < points.length; i += 2) {
      const [p, q] = [points[i], points[i + 1]];
      const forward = inverseTriaxialGeodesic(p, q, options);
      const backward = inverseTriaxialGeodesic(q, p, options);
      const scale = ellipsoid.b;
      assert.ok(Math.abs(forward.distance - backward.distance) <= 1e-13 * scale, "distance symmetry");
      assert.ok(Math.abs(forward.reducedLength - backward.reducedLength) <= 1e-12 * scale, "m12 symmetry");
      assert.ok(Math.abs(forward.geodesicScale12 - backward.geodesicScale21) <= 1e-12, "M12 = reversed M21");
      assert.ok(Math.abs(forward.geodesicScale21 - backward.geodesicScale12) <= 1e-12, "M21 = reversed M12");
      const end = directTriaxialGeodesic(p, forward.initialAzimuthDegrees, forward.distance, options);
      assert.ok(cartesianDistance(triaxialToCartesian(end, options), triaxialToCartesian(q, options)) <= 1e-13 * scale, "closure");
      assert.ok(headingDifference(end.finalAzimuthDegrees, forward.finalAzimuthDegrees) <= 1e-12, "final heading");
    }
  }
});

test("m12 and M21 agree with finite differences of the direct problem", () => {
  for (const ellipsoid of [CAYLEY, EARTH3, MILD]) {
    const options = { ellipsoid };
    const scale = ellipsoid.b;
    for (const [start, azimuth, length] of [
      [{ beta: 12, omega: -40 }, 63, 1.3],
      [{ beta: -50, omega: 100 }, 200, 2.6],
      [{ beta: 89, omega: 3 }, 300, 0.7],
    ]) {
      const s = length * scale;
      const centre = directTriaxialGeodesic(start, azimuth, s, options);
      const h = 1e-4;
      const plus = triaxialToCartesian(directTriaxialGeodesic(start, azimuth + h, s, options), options);
      const minus = triaxialToCartesian(directTriaxialGeodesic(start, azimuth - h, s, options), options);
      const spread = cartesianDistance(plus, minus) / ((2 * h * Math.PI) / 180);
      assert.ok(Math.abs(spread - Math.abs(centre.reducedLength)) <= 1e-6 * scale, `m12 ${spread} ${centre.reducedLength}`);
      const ds = 1e-4 * scale;
      const longer = directTriaxialGeodesic(start, azimuth, s + ds, options).reducedLength;
      const shorter = directTriaxialGeodesic(start, azimuth, s - ds, options).reducedLength;
      assert.ok(Math.abs((longer - shorter) / (2 * ds) - centre.geodesicScale21) <= 1e-7, "M21 = dm12/ds");
    }
    const short = inverseTriaxialGeodesic({ beta: 20, omega: 30 }, { beta: 20.01, omega: 30.01 }, options);
    assert.ok(Math.abs(short.reducedLength / short.distance - 1) <= 1e-3, "m12 ~ s12 for short lines");
    assert.ok(Math.abs(short.geodesicScale12 - 1) <= 1e-3 && Math.abs(short.geodesicScale21 - 1) <= 1e-3, "M ~ 1 for short lines");
  }
});

const DEGREE = Math.PI / 180;

/** Wraps degrees to [-180, 180). */
function wrap(degrees) {
  return ((((degrees + 180) % 360) + 360) % 360) - 180;
}

/** Random pairs and near-antipodal pairs (offsets of a few tenths of a degree). */
function biaxialPairs() {
  const pairs = [];
  const points = pointsOn(10, 99);
  for (let i = 0; i + 1 < points.length; i += 2) pairs.push([points[i], points[i + 1]]);
  for (const [k, p] of pointsOn(4, 5).entries()) {
    const near = { beta: Math.max(-89, Math.min(89, -p.beta + 0.3 - 0.2 * k)), omega: wrap(p.omega + 180 - 0.7 + 0.4 * k) };
    pairs.push([p, near]);
  }
  return pairs;
}

/**
 * Compares the triaxial solver on a biaxial shape with the biaxial solver.
 * `limit.geographic` maps (beta, omega) to the biaxial (latitude, longitude),
 * `limit.turn` gives the biaxial azimuth minus the triaxial heading at a point.
 */
function compareWithBiaxial(options, biaxial, limit, pairs) {
  // The integrator's accuracy is about 5e-14 of the axes.
  const length = 1e-13 * options.ellipsoid.a;
  for (const [p, q] of pairs) {
    const tri = inverseTriaxialGeodesic(p, q, options);
    const bi = inverseGeodesic(limit.geographic(p), limit.geographic(q), biaxial);
    const label = `${JSON.stringify(p)} ${JSON.stringify(q)}`;
    const m12 = Math.abs(bi.reducedLengthMetres);
    assert.ok(Math.abs(tri.distance - bi.distanceMetres) <= length, `distance ${label}: ${tri.distance} ${bi.distanceMetres}`);
    assert.ok(headingDifference(tri.initialAzimuthDegrees + limit.turn(p), bi.initialBearingDegrees) * m12 <= length, `azimuth 1 ${label}`);
    assert.ok(headingDifference(tri.finalAzimuthDegrees + limit.turn(q), bi.finalBearingDegrees) * m12 <= length, `azimuth 2 ${label}`);
    assert.ok(Math.abs(tri.reducedLength - bi.reducedLengthMetres) <= length, `m12 ${label}`);
    assert.ok(Math.abs(tri.geodesicScale12 - bi.geodesicScale12) <= 1e-13, `M12 ${label}`);
    assert.ok(Math.abs(tri.geodesicScale21 - bi.geodesicScale21) <= 1e-13, `M21 ${label}`);
    const direct = directTriaxialGeodesic(p, 37, 15e6, options);
    const reference = directGeodesic(limit.geographic(p), 37 + limit.turn(p), 15e6, biaxial);
    assert.ok(Math.abs(direct.reducedLength - reference.reducedLengthMetres) <= length, `direct m12 ${label}`);
    assert.ok(Math.abs(direct.geodesicScale12 - reference.geodesicScale12) <= 1e-13, `direct M12 ${label}`);
    assert.ok(Math.abs(direct.geodesicScale21 - reference.geodesicScale21) <= 1e-13, `direct M21 ${label}`);
  }
}

test("an oblate triaxial ellipsoid (a = b) reproduces the biaxial solver, near antipodes included", () => {
  const a = 6378137;
  const c = 6356752.314245;
  // beta is the parametric latitude, tan(phi) = (a/c) tan(beta); omega is the longitude.
  compareWithBiaxial({ ellipsoid: { a, b: a, c } }, { ellipsoid: { a, b: c, f: (a - c) / a } }, {
    geographic: (point) => ({ latitude: Math.atan((a / c) * Math.tan(point.beta * DEGREE)) / DEGREE, longitude: point.omega }),
    turn: () => 0,
  }, biaxialPairs());
});

test("a prolate triaxial ellipsoid (b = c) reproduces the biaxial solver, near antipodes included", () => {
  const a = 6420000;
  const b = 6378137;
  // The symmetry axis is X: 90 - |omega| is the parametric latitude
  // (tan(phi) = (b/a) tan(psi)), the longitude is beta for omega > 0 and
  // 180 - beta for omega < 0, and the biaxial azimuth is the heading plus
  // 90 degrees (omega > 0) or minus 90 degrees (omega < 0).
  const pairs = biaxialPairs().map((pair) =>
    pair.map((point) => ({ beta: point.beta, omega: Math.abs(point.omega) < 1 || Math.abs(point.omega) > 179 ? point.omega + 2 : point.omega })),
  );
  compareWithBiaxial({ ellipsoid: { a, b, c: b } }, { ellipsoid: { a: b, b: a, f: (b - a) / b } }, {
    geographic: (point) => ({
      latitude: Math.atan((b / a) * Math.tan((90 - Math.abs(point.omega)) * DEGREE)) / DEGREE,
      longitude: wrap(point.omega > 0 ? point.beta : 180 - point.beta),
    }),
    turn: (point) => (point.omega > 0 ? 90 : -90),
  }, pairs);
});

test("a sphere gives great circles", () => {
  const radius = 2;
  const options = { ellipsoid: { a: radius, b: radius, c: radius } };
  for (const [p, q] of [
    [{ beta: 10, omega: 20 }, { beta: -35, omega: 140 }],
    [{ beta: 0, omega: 0 }, { beta: 0, omega: 179 }],
    [{ beta: 60, omega: -170 }, { beta: 61, omega: 170 }],
  ]) {
    const toUnit = (point) => {
      const [b, w] = [(point.beta * Math.PI) / 180, (point.omega * Math.PI) / 180];
      return [Math.cos(b) * Math.cos(w), Math.cos(b) * Math.sin(w), Math.sin(b)];
    };
    const [u, v] = [toUnit(p), toUnit(q)];
    const sigma = Math.atan2(Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]), u[0] * v[0] + u[1] * v[1] + u[2] * v[2]);
    const result = inverseTriaxialGeodesic(p, q, options);
    assert.ok(Math.abs(result.distance - radius * sigma) <= 1e-13 * radius);
    assert.ok(Math.abs(result.reducedLength - radius * Math.sin(sigma)) <= 1e-13 * radius);
    assert.ok(Math.abs(result.geodesicScale12 - Math.cos(sigma)) <= 1e-13);
    assert.ok(Math.abs(result.geodesicScale21 - Math.cos(sigma)) <= 1e-13);
  }
});

test("triaxial coordinates round-trip and zero lengths are exact", () => {
  const options = { ellipsoid: CAYLEY };
  for (const point of pointsOn(20, 7)) {
    const back = cartesianToTriaxial(triaxialToCartesian(point, options), options);
    assert.ok(Math.abs(back.beta - point.beta) <= 1e-12 && Math.abs(back.omega - point.omega) <= 1e-12);
  }
  const R = triaxialToCartesian({ beta: 30, omega: 40 }, options);
  const scaled = cartesianToTriaxial({ x: 3 * R.x, y: 3 * R.y, z: 3 * R.z }, options);
  assert.ok(Math.abs(scaled.beta - 30) <= 1e-12 && Math.abs(scaled.omega - 40) <= 1e-12);
  const same = inverseTriaxialGeodesic({ beta: 30, omega: 40 }, { beta: 30, omega: 40 }, options);
  assert.deepEqual(same, {
    distance: 0,
    initialAzimuthDegrees: null,
    finalAzimuthDegrees: null,
    reducedLength: 0,
    geodesicScale12: 1,
    geodesicScale21: 1,
    ambiguous: false,
  });
  const still = directTriaxialGeodesic({ beta: 30, omega: 40 }, 25, 0, options);
  assert.ok(Math.abs(still.beta - 30) <= 1e-13 && Math.abs(still.omega - 40) <= 1e-13);
  assert.ok(Math.abs(still.finalAzimuthDegrees - 25) <= 1e-12);
  assert.equal(still.reducedLength, 0);
});

test("triaxial functions reject invalid input with coded errors", () => {
  const options = { ellipsoid: CAYLEY };
  const code = (fn, expected) => assert.throws(fn, (error) => error.code === expected);
  code(() => inverseTriaxialGeodesic({ beta: 0, omega: 0 }, { beta: 1, omega: 1 }), "INVALID_ARGUMENT");
  code(() => inverseTriaxialGeodesic({ beta: 0, omega: 0 }, { beta: 1, omega: 1 }, { ellipsoid: { a: 1, b: 2, c: 1 } }), "INVALID_ARGUMENT");
  code(() => inverseTriaxialGeodesic({ beta: 0, omega: 0 }, { beta: 1, omega: 1 }, { ellipsoid: { a: 1, b: 1, c: 0 } }), "INVALID_ARGUMENT");
  code(() => inverseTriaxialGeodesic({ beta: 91, omega: 0 }, { beta: 1, omega: 1 }, options), "LATITUDE_OUT_OF_RANGE");
  code(() => inverseTriaxialGeodesic({ beta: 0, omega: 181 }, { beta: 1, omega: 1 }, options), "LONGITUDE_OUT_OF_RANGE");
  code(() => inverseTriaxialGeodesic({ beta: "x", omega: 0 }, { beta: 1, omega: 1 }, options), "INVALID_NUMBER");
  code(() => inverseTriaxialGeodesic([0, 0], { beta: 1, omega: 1 }, options), "INVALID_ARGUMENT");
  code(() => directTriaxialGeodesic({ beta: 0, omega: 0 }, 10, -1, options), "INVALID_ARGUMENT");
  code(() => directTriaxialGeodesic({ beta: 0, omega: 0 }, "north", 1, options), "INVALID_NUMBER");
  code(() => cartesianToTriaxial({ x: 0, y: 0, z: 0 }, options), "INVALID_ARGUMENT");
});

test("a long direct line stays fast: the step tolerance follows the size of the Jacobi values", () => {
  // 100 axis units is 16 laps of the Cayley ellipsoid, where m12 grows past
  // 60; an absolute tolerance there split every step 4096 times (about 4 s).
  const started = performance.now();
  const end = directTriaxialGeodesic({ beta: 40, omega: 30 }, 45, 100, { ellipsoid: CAYLEY });
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 1000, `${elapsed.toFixed(0)} ms`);
  assert.ok(Math.abs(end.beta - -60.252705166) < 1e-6, String(end.beta));
  assert.ok(Math.abs(end.omega - -69.006025734) < 1e-6, String(end.omega));
});

test("geodesics accept a/c up to 10 and direct lines up to 20000 integration steps", () => {
  const limit = (fn) => assert.throws(fn, (error) => error.code === "INPUT_LIMIT_EXCEEDED");
  // Cayley: a step is 0.4 c²/a ≈ 0.1414, so the longest line is about 2828.
  assert.ok(Number.isFinite(directTriaxialGeodesic({ beta: 40, omega: 30 }, 45, 2800, { ellipsoid: CAYLEY }).beta));
  limit(() => directTriaxialGeodesic({ beta: 40, omega: 30 }, 45, 2900, { ellipsoid: CAYLEY }));
  // The Earth's longest line is about 5.07e10 m, some 1260 times round it.
  assert.ok(Number.isFinite(directTriaxialGeodesic({ beta: 40, omega: 30 }, 45, 5e10, { ellipsoid: EARTH3 }).beta));
  limit(() => directTriaxialGeodesic({ beta: 40, omega: 30 }, 45, 5.1e10, { ellipsoid: EARTH3 }));
  const ten = { ellipsoid: { a: 10, b: 5, c: 1 } };
  assert.ok(inverseTriaxialGeodesic({ beta: 10, omega: 20 }, { beta: -30, omega: 150 }, ten).distance > 0);
  limit(() => inverseTriaxialGeodesic({ beta: 10, omega: 20 }, { beta: -30, omega: 150 }, { ellipsoid: { a: 10.01, b: 5, c: 1 } }));
  limit(() => directTriaxialGeodesic({ beta: 0, omega: 0 }, 45, 1, { ellipsoid: { a: 10.01, b: 5, c: 1 } }));
  // The Cartesian conversions do not integrate and keep any shape.
  assert.ok(Number.isFinite(triaxialToCartesian({ beta: 10, omega: 20 }, { ellipsoid: { a: 1e6, b: 1, c: 1 } }).x));
});

test("a direct line whose Jacobi values leave the double range is rejected at once", () => {
  const options = { ellipsoid: CAYLEY };
  // The middle ellipse y = 0 is unstable: m12 grows about 10^13.6 times per
  // 100 units and passes 1.8e308 near s = 2253, well inside the step limit.
  const longest = directTriaxialGeodesic({ beta: 0, omega: 0 }, 0, 2200, options);
  assert.equal(longest.reducedLength, 1.3291750985303744e300);
  assert.equal(longest.geodesicScale12, -1.87973745111026e300);
  assert.equal(longest.geodesicScale21, 3.2234683414089744e300);
  assert.ok(Number.isFinite(directTriaxialGeodesic({ beta: 0, omega: 0 }, 0, 2252, options).reducedLength));
  const started = performance.now();
  for (const [start, azimuth] of [[{ beta: 0, omega: 0 }, 0], [{ beta: 90, omega: 0 }, 90]]) {
    for (const s of [2262, 2828]) {
      assert.throws(() => directTriaxialGeodesic(start, azimuth, s, options), (error) => error.code === "INPUT_LIMIT_EXCEEDED", `s = ${s}`);
    }
  }
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 8000, `${elapsed.toFixed(0)} ms for four lines`);
  // m12 is still finite in units of b here, but not in the unit of the axes.
  const large = { ellipsoid: { a: Math.SQRT2 * 1e10, b: 1e10, c: Math.SQRT1_2 * 1e10 } };
  assert.throws(() => directTriaxialGeodesic({ beta: 0, omega: 0 }, 0, 2252e10, large), (error) => error.code === "INPUT_LIMIT_EXCEEDED");
});

test("very large and very small semiaxes keep their shape", () => {
  const point = { beta: 30, omega: 40 };
  const end = { beta: -20, omega: 100 };
  const unit = { ellipsoid: { a: 3, b: 2, c: 1 } };
  const R = triaxialToCartesian(point, unit);
  const line = inverseTriaxialGeodesic(point, end, unit);
  const reached = directTriaxialGeodesic(point, 50, 2, unit);
  for (const scale of [2 ** -700, 2 ** -330, 2 ** 330, 2 ** 700]) {
    // A power of two scales every length without rounding.
    const options = { ellipsoid: { a: 3 * scale, b: 2 * scale, c: scale } };
    const scaled = triaxialToCartesian(point, options);
    assert.deepEqual([scaled.x / scale, scaled.y / scale, scaled.z / scale], [R.x, R.y, R.z], `position at ${scale}`);
    assert.equal(inverseTriaxialGeodesic(point, end, options).distance / scale, line.distance, `inverse at ${scale}`);
    const direct = directTriaxialGeodesic(point, 50, 2 * scale, options);
    assert.deepEqual([direct.beta, direct.omega, direct.reducedLength / scale], [reached.beta, reached.omega, reached.reducedLength], `direct at ${scale}`);
  }
  const huge = { ellipsoid: { a: 1.7e308, b: 1.7e308, c: 1.7e308 } };
  assert.throws(() => inverseTriaxialGeodesic({ beta: 0, omega: 0 }, { beta: 0, omega: 170 }, huge), (error) => error.code === "INPUT_LIMIT_EXCEEDED");
});

test("a point opposite the start on a surface of revolution is solved in bounded time", () => {
  // Every heading (or a whole range of them) gives a shortest line here; the
  // search used to spend 7 to 80 s pairing hundreds of equal lines.
  const wgs84 = { a: 6378137, b: 6378137, c: 6356752.314245179 };
  for (const [ellipsoid, start, end, distance] of [
    [{ a: 1, b: 1, c: 1 }, { beta: 30, omega: 40 }, { beta: -30, omega: -140 }, Math.PI],
    [{ a: 6371000, b: 6371000, c: 6371000 }, { beta: 30, omega: 40 }, { beta: -29.999999999943, omega: -140 }, 6371000 * (Math.PI - (57e-12 * Math.PI) / 180)],
    [wgs84, { beta: 90, omega: 0 }, { beta: -90, omega: 0 }, 20003931.458625447],
  ]) {
    const options = { ellipsoid };
    const started = performance.now();
    const result = inverseTriaxialGeodesic(start, end, options);
    const elapsed = performance.now() - started;
    const label = JSON.stringify([ellipsoid, start, end]);
    assert.ok(elapsed < 5000, `${label}: ${elapsed.toFixed(0)} ms`);
    assert.ok(Math.abs(result.distance - distance) <= 1e-13 * ellipsoid.a, `${label}: distance ${result.distance}`);
    assert.equal(result.ambiguous, true, `${label}: ambiguous`);
    const reached = directTriaxialGeodesic(start, result.initialAzimuthDegrees, result.distance, options);
    assert.ok(cartesianDistance(triaxialToCartesian(reached, options), triaxialToCartesian(end, options)) <= 1e-12 * ellipsoid.a, `${label}: closure`);
  }
});

test("lines from 10 um to 100 m are never ambiguous", () => {
  const earth = 6378137;
  let state = 2024;
  const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
  for (const ellipsoid of [EARTH3, CAYLEY, { a: earth, b: earth, c: 6356752.314245179 }, { a: 6371000, b: 6371000, c: 6371000 }]) {
    const options = { ellipsoid };
    for (let decade = -5; decade < 2; decade += 1) {
      for (let i = 0; i < 40; i += 1) {
        // Always four numbers, as in Java: with its lines the test finds a
        // solver that calls some of them ambiguous.
        const random = [next(), next(), next(), next()];
        const length = (10 ** (decade + random[0]) * ellipsoid.b) / earth;
        // Every fourth start is on the ellipse beta = 0 and heads along it,
        // where a line has a mirror image; every eighth is an umbilic or pole.
        const onEllipse = i % 4 === 1;
        let start = { beta: (Math.asin(2 * random[1] - 1) * 180) / Math.PI, omega: 360 * random[2] - 180 };
        if (onEllipse) start = { beta: 0, omega: start.omega };
        else if (i % 8 === 3) start = { beta: 90, omega: 0 };
        const reached = directTriaxialGeodesic(start, onEllipse ? 90 : 360 * random[3], length, options);
        const end = { beta: onEllipse ? 0 : reached.beta, omega: reached.omega };
        const result = inverseTriaxialGeodesic(start, end, options);
        const label = `${JSON.stringify([ellipsoid, start, end])}: ${result.distance}`;
        assert.ok(Math.abs(result.distance - length) <= 1e-13 * ellipsoid.a, `${label} for ${length}`);
        assert.equal(result.ambiguous, false, label);
      }
    }
  }
});

test("a line that ends just short of a conjugate point is not ambiguous, one just past it is", () => {
  // The heading of such a line is known only to about 1e-14 / m12, so two
  // Newton runs that end on the same line differ by more than 1e-6 degrees.
  const wgs84 = { ellipsoid: { a: 6378137, b: 6378137, c: 6356752.314245179 } };
  for (const metres of [1e-3, 0.1, 10]) {
    const end = { beta: -90 + (metres / 6378137) / DEGREE, omega: 17 };
    const result = inverseTriaxialGeodesic({ beta: 90, omega: 0 }, end, wgs84);
    assert.equal(result.ambiguous, false, `${metres} m from the opposite pole`);
  }
  // The heading 90 line from (32, 50) meets its conjugate point, an end of the
  // cut locus beta = -32, at omega = 179.465464930184 on the Cayley ellipsoid.
  for (const offset of [1e-8, 1e-7, 1e-5, 1e-3]) {
    for (const [sign, expected] of [[-1, false], [1, true]]) {
      const omega = 179.465464930184 + (sign * offset) / DEGREE;
      const result = inverseTriaxialGeodesic({ beta: 32, omega: 50 }, { beta: -32, omega }, { ellipsoid: CAYLEY });
      assert.equal(result.ambiguous, expected, `${sign * offset} rad past the conjugate point`);
    }
  }
});

test("both equally short lines are found right past the end of a cut locus", () => {
  // The heading 90 line from (beta, omega) meets its conjugate point at beta2 =
  // -beta and the omega2 below, computed with the direct problem. Past it two
  // lines of one length leave on both sides of a longer middle one; before it
  // the line is the only shortest one.
  const shapes = {
    WGS84: { a: 6378137, b: 6378137, c: 6356752.314245179 },
    EARTH3: { a: 6378172, b: 6378102, c: 6356752 },
    THREE: { a: 3, b: 2, c: 1 },
    CAYLEY,
    PROLATE: { a: 1.2, b: 1, c: 1 },
  };
  for (const [name, beta, omega, limit] of [
    ["WGS84", 0, 15, -165.603505919655],
    ["WGS84", 30, 60, -120.522541636299],
    ["WGS84", -45, 40, -140.426563904719],
    ["EARTH3", 0, -160, 19.397247218052],
    ["EARTH3", 5, -100, 79.397858805026],
    ["EARTH3", 70, 15, -165.206137677428],
    ["THREE", 30, 60, 162.301037809645],
    ["THREE", 70, -160, -7.104654921974],
    ["CAYLEY", 0, 40, 166.491579195647],
    ["CAYLEY", 70, 15, 177.837902429948],
    ["PROLATE", 0, 15, -167.145270719447],
    ["PROLATE", -45, 40, -151.065723487096],
  ]) {
    const ellipsoid = shapes[name];
    for (const offset of [-1e-6, -1e-8, 1e-8, 1e-6, 3e-5]) {
      const first = { beta, omega };
      const second = { beta: -beta, omega: limit + offset / DEGREE };
      for (const [start, end] of [[first, second], [second, first]]) {
        const label = `${name} ${JSON.stringify([start, end])}`;
        const result = inverseTriaxialGeodesic(start, end, { ellipsoid });
        assert.equal(result.ambiguous, offset > 0, label);
        assert.ok(result.reducedLength > -1e-9 * ellipsoid.b, `${label}: past its conjugate point`);
      }
    }
  }
});

test("the shortest line is found near the end of a cut locus, off the opposite latitude too", () => {
  // Lengths from GeodSolve -E and Geod3Solve (CAYLEY). The solver used to return
  // a line longer by up to 3.97 a here, or none, or a different one each way.
  const WGS84 = { a: 6378137, b: 6378137, c: 6356752.314245179 };
  const OBLATE = { a: 3, b: 3, c: 1 };
  for (const [ellipsoid, beta1, omega1, beta2, omega2, distance] of [
    [WGS84, 0, 0, 1e-9, 179.396494, 19970326.36217844],
    [OBLATE, 0, 0, 1e-6, 60, 3.141592653571394],
    [{ a: 2, b: 2, c: 1 }, 0, 0, 1e-8, 90, 3.141592653589737],
    [CAYLEY, 0, -10.086985286325216, -1.4198746245516132e-10, -134.89182455636777, 2.788930544294213],
    [WGS84, -22.775646393554393, -38.341491994607026, 22.775645856616233, 142.21474457267462, 19975382.6174226],
    [OBLATE, 64.21348025032783, -179.25384080037475, -64.21350295122107, -41.905906081437, 6.19008435628861],
  ]) {
    const first = { beta: beta1, omega: omega1 };
    const second = { beta: beta2, omega: omega2 };
    for (const [start, end] of [[first, second], [second, first]]) {
      const label = JSON.stringify([ellipsoid, start, end]);
      const result = inverseTriaxialGeodesic(start, end, { ellipsoid });
      assert.ok(Math.abs(result.distance - distance) <= 1e-13 * ellipsoid.b, `${label}: ${result.distance}`);
      assert.ok(result.reducedLength > 0 && !result.ambiguous, label);
    }
  }
  // Two equal lines 0.0008 degrees on either side of a middle one (Geod3Solve).
  for (const [a, b, c, beta1, omega1, beta2, omega2, distance] of [
    [10, 3, 1, 0, 60, 0, 120.535933, 10.12620287043572],
    [10, 1, 1, 10, 90, -10, -177.9914809, 10.19568890967229],
  ]) {
    const first = { beta: beta1, omega: omega1 };
    const second = { beta: beta2, omega: omega2 };
    for (const [start, end] of [[first, second], [second, first]]) {
      const label = JSON.stringify([a, b, c, start, end]);
      const result = inverseTriaxialGeodesic(start, end, { ellipsoid: { a, b, c } });
      assert.ok(Math.abs(result.distance - distance) <= 1e-13 * b, `${label}: ${result.distance}`);
      assert.ok(result.reducedLength > 0 && result.ambiguous, label);
    }
  }
});

test("pairs on which the triaxial solver returned a longer line or missed its twin", () => {
  const solve = (a, b, c, start, end) => inverseTriaxialGeodesic(
    { beta: start[0], omega: start[1] }, { beta: end[0], omega: end[1] }, { ellipsoid: { a, b, c } });
  // Two lines (GeodSolve -E: a12 = 180); the second pair leaves at 84.653 or 95.347.
  const near = solve(6378137, 6378137, 6356752.314245179,
    [56.498851074138656, 73.3711513504386], [-56.498851074138656, -106.96175927177791]);
  assert.equal(near.ambiguous, true);
  const far = solve(6378137, 6378137, 6356752.314245179,
    [46.70632972265594, -146.33687264285982], [-46.70632972265594, 33.25126577895717]);
  assert.equal(far.ambiguous, true);
  assert.ok(Math.abs(far.initialAzimuthDegrees - 84.653) < 1e-3, `${far.initialAzimuthDegrees}`);
  // Geod3Solve: 4.44854998044845 at heading 90.2109; the middle line is 3.3e-10 longer.
  const middle = solve(3, 2, 1, [0, 53.794077057391405], [0, 143.99637335885507]);
  assert.ok(middle.distance <= 4.44854998044845 + 1e-12, `${middle.distance}`);
  assert.ok(middle.ambiguous && middle.reducedLength > 0);
  // The flag needs the finest fan around a focus of a nearly round surface.
  const round = solve(1.0000002212619115, 1.0000002212619115, 1,
    [72.92700946331024, 0], [-72.92700946331024, 179.99998831015952]);
  assert.equal(round.ambiguous, true);
  // Without a cut-off the search over pairs of equal lines takes 17 times longer.
  const start = performance.now();
  solve(3.5203916376095474, 1, 1, [90, 0], [-89.99999999999608, -179.99999999997146]);
  assert.ok(performance.now() - start < 4000, "too slow");
});

test("the inverse from an umbilic finds the shortest line right up to the opposite umbilic", () => {
  // Every line from an umbilic is the shortest one until it meets the opposite
  // umbilic, so the inverse has to return the length of the direct line. Points
  // closer to it than the seed tracer's error used to give NO_CONVERGENCE or a
  // line longer by up to 9e-5 b.
  const start = { beta: 90, omega: 0 };
  for (const ellipsoid of [CAYLEY, EARTH3, { a: 3, b: 2, c: 1 }]) {
    const options = { ellipsoid };
    const whole = inverseTriaxialGeodesic(start, { beta: -90, omega: 180 }, options).distance;
    for (const gap of [1e-8, 1e-6, 1e-4]) {
      for (const heading of [0, 63, 118]) {
        const length = whole - gap * ellipsoid.b;
        const end = directTriaxialGeodesic(start, heading, length, options);
        const label = `${JSON.stringify(ellipsoid)} heading ${heading}, ${gap} b before the opposite umbilic`;
        for (const [from, to] of [[start, end], [end, start]]) {
          const result = inverseTriaxialGeodesic({ beta: from.beta, omega: from.omega }, { beta: to.beta, omega: to.omega }, options);
          assert.ok(Math.abs(result.distance - length) <= 2e-13 * ellipsoid.b, `${label}: ${result.distance} for ${length}`);
          assert.equal(result.ambiguous, false, `${label}: ambiguous`);
        }
      }
    }
  }
});
