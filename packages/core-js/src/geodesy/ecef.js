// WGS 84 geodetic <-> Earth-Centred Earth-Fixed (ECEF) Cartesian coordinates.
//
// The forward conversion is the closed form given by EPSG Guidance Note 7-2,
// section 2.2.1 (X = (N + h) cos φ cos λ, ...). The reverse conversion is a
// port of GeographicLib's Geocentric::IntReverse, which implements H. Vermeille,
// "An analytical method to transform geocentric into geodetic coordinates",
// J. Geodesy 85(2), 105-117 (2011), with C. F. F. Karney's changes for points
// near the centre and the poles.
//
// Ported from GeographicLib 2.7 (src/Geocentric.cpp and
// include/GeographicLib/Geocentric.hpp, https://github.com/geographiclib/
// geographiclib; MIT/X11 licence). Changes: plain exported functions, the
// library's own WGS84 constants and degree-based sincosd/atan2d helpers, no
// rotation matrix.
//
// Copyright (c) Charles Karney (2008-2022) <karney@alum.mit.edu> and licensed
// under the MIT/X11 License. For more information, see
// https://geographiclib.sourceforge.io/

import {
  atan2d,
  sincosd,
} from "./core/angles.js";
import {
  WGS84,
  WGS84_DERIVED,
} from "./core/ellipsoid.js";
import { isNamedPoint, requireNamedPoint } from "./core/arguments.js";
import { parseCoordinateNumber, parseMetres } from "./core/numbers.js";
import { ConvertToolsError } from "../errors.js";

const E2 = WGS84_DERIVED.e2;
const E2M = 1 - E2;
const E2A = Math.abs(E2);
const E4A = E2 * E2;
const MAX_RADIUS = (2 * WGS84.a) / Number.EPSILON;

// C libm's hypot (used by GeographicLib) rounds x*x + y*y directly at the
// magnitudes of this API; V8's Math.hypot can differ by an ulp, which shows up
// in the height of far points. The middle branch keeps that behaviour where
// both squares are representable; outside it, scaling by the larger magnitude
// is safe over the whole double range (tiny squares would underflow, huge ones
// would overflow).
function hypot(x, y) {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const scale = Math.max(ax, ay);
  if (scale === 0) return 0;
  if (scale >= 1e-150 && scale <= 1e150) {
    return Math.sqrt(x * x + y * y);
  }
  const ratio = Math.min(ax, ay) / scale;
  return scale * Math.sqrt(1 + ratio * ratio);
}

/**
 * Converts geodetic coordinates on the WGS 84 ellipsoid to ECEF Cartesian
 * coordinates in metres.
 *
 * Call it with one object, geodeticToEcef({ latitude, longitude, height }):
 * its order cannot be mistaken. Without `height` the point is on the
 * ellipsoid; other properties are ignored.
 *
 * @param {number | string | import("../types.js").GeoPointWithHeight} latitudeValue
 *   degrees, -90 … 90, or the point
 * @param {number | string} [longitudeValue] degrees, -180 … 180; not used with
 *   a point
 * @param {number | string} [heightValue=0] ellipsoidal height in metres; not
 *   used with a point
 * @returns {import("../types.js").EcefCoordinate} x, y, z in metres
 * @throws {import("../errors.js").ConvertToolsError} INVALID_NUMBER,
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE, INVALID_ARGUMENT (point)
 */
export function geodeticToEcef(latitudeValue, longitudeValue, heightValue = 0) {
  if (isNamedPoint(latitudeValue)) {
    requireNamedPoint(latitudeValue, arguments, 1);
    const { latitude, longitude, height = 0 } = latitudeValue;
    return toEcef(latitude, longitude, height);
  }
  return toEcef(latitudeValue, longitudeValue, heightValue);
}

function toEcef(latitudeValue, longitudeValue, heightValue) {
  const latitude = parseCoordinateNumber(latitudeValue, "Latitude");
  const longitude = parseCoordinateNumber(longitudeValue, "Longitude");
  const height = parseMetres(heightValue, "Height");
  if (latitude < -90 || latitude > 90) {
    throw new ConvertToolsError("LATITUDE_OUT_OF_RANGE", "Latitude must be between -90 and 90.");
  }
  if (longitude < -180 || longitude > 180) {
    throw new ConvertToolsError("LONGITUDE_OUT_OF_RANGE", "Longitude must be between -180 and 180.");
  }

  const [sinPhi, cosPhi] = sincosd(latitude);
  const [sinLambda, cosLambda] = sincosd(longitude);
  const n = WGS84.a / Math.sqrt(1 - E2 * sinPhi * sinPhi);
  const z = (E2M * n + height) * sinPhi;
  const x = (n + height) * cosPhi * cosLambda;
  const y = (n + height) * cosPhi * sinLambda;
  return { x, y, z };
}

/**
 * Converts ECEF Cartesian coordinates in metres on the WGS 84 ellipsoid to
 * geodetic latitude, longitude and ellipsoidal height. The result is the
 * solution with the smallest |height| (GeographicLib's convention); for points
 * inside the evolute this may be a point near a pole rather than the nearest
 * point in the Euclidean sense.
 *
 * @param {number | string} xValue metres
 * @param {number | string} yValue metres
 * @param {number | string} zValue metres
 * @returns {import("../types.js").GeodeticCoordinate} latitude and longitude
 *   in degrees, height in metres
 * @throws {import("../errors.js").ConvertToolsError} INVALID_NUMBER
 */
export function ecefToGeodetic(xValue, yValue, zValue) {
  const x = parseMetres(xValue, "X");
  const y = parseMetres(yValue, "Y");
  const z = parseMetres(zValue, "Z");

  // GeographicLib Geocentric::IntReverse (Vermeille 2011, Karney's changes).
  let radius = hypot(x, y);
  let sinLambda = radius !== 0 ? y / radius : 0;
  let cosLambda = radius !== 0 ? x / radius : 1;
  let distance = hypot(radius, z); // distance to the centre
  let sinPhi;
  let cosPhi;
  if (distance > MAX_RADIUS) {
    // More than 12 million light years away: treat the earth as a point and
    // the distance above as the height. Scaling by 2 avoids overflow when
    // X and Y are finite but their hypot overflows.
    radius = hypot(x / 2, y / 2);
    sinLambda = radius !== 0 ? y / 2 / radius : 0;
    cosLambda = radius !== 0 ? x / 2 / radius : 1;
    const h = hypot(z / 2, radius);
    sinPhi = z / 2 / h;
    cosPhi = radius / h;
  } else if (E4A === 0) {
    // Spherical case. The origin maps to the north pole, as for an ellipsoid.
    const h = hypot(distance === 0 ? 1 : z, radius);
    sinPhi = (distance === 0 ? 1 : z) / h;
    cosPhi = radius / h;
    distance -= WGS84.a;
  } else {
    // Prolate spheroids are handled by swapping radius and z here and by
    // switching the arguments to atan2 at the end.
    const scaledRadius = radius / WGS84.a;
    const scaledZ = z / WGS84.a;
    let p = scaledRadius * scaledRadius;
    let q = E2M * scaledZ * scaledZ;
    const r = (p + q - E4A) / 6;
    if (WGS84.f < 0) {
      [p, q] = [q, p];
    }
    if (!(E4A * q === 0 && r <= 0)) {
      // Avoid division by zero when r = 0 by multiplying the equations for s
      // and t by r^3 and r, respectively.
      const s = (E4A * p * q) / 4; // s = r^3 * s
      const r2 = r * r;
      const r3 = r * r2;
      const disc = s * (2 * r3 + s);
      let u = r;
      if (disc >= 0) {
        let t3 = s + r3;
        // Pick the sign of the square root that maximises |T3|; this
        // minimises cancellation. T3 = (r * t)^3.
        t3 += t3 < 0 ? -Math.sqrt(disc) : Math.sqrt(disc);
        const t = Math.cbrt(t3); // cbrt always returns the real root
        u += t + (t !== 0 ? r2 / t : 0);
      } else {
        // T is complex, but u is real. Of the three cube roots, choose the one
        // that avoids cancellation (disc < 0 implies r < 0).
        const angle = Math.atan2(Math.sqrt(-disc), -(s + r3));
        u += 2 * r * Math.cos(angle / 3);
      }
      const v = Math.sqrt(u * u + E4A * q); // guaranteed positive
      // Avoid loss of accuracy when u < 0. Underflow does not occur in
      // e4 * q / (v - u) because u ~ e^4 when q is small and u < 0.
      const uv = u < 0 ? (E4A * q) / (v - u) : u + v;
      // Guard against w going negative due to roundoff in uv - q.
      const w = Math.max(0, (E2A * (uv - q)) / (2 * v));
      // Rearrange k to avoid cancellation. Division by 0 is impossible because
      // uv > 0 and w >= 0.
      const k = uv / (Math.sqrt(uv + w * w) + w);
      const k1 = WGS84.f >= 0 ? k : k - E2;
      const k2 = WGS84.f >= 0 ? k + E2 : k;
      const d = (k1 * radius) / k2;
      const h = hypot(z / k1, radius / k2);
      sinPhi = z / k1 / h;
      cosPhi = radius / k2 / h;
      distance = (1 - E2M / k1) * hypot(d, z);
    } else {
      // e4 * q == 0 && r <= 0: k = 0 on the equatorial plane (oblate) and
      // k + e^2 = 0 on the rotation axis (prolate), so take the limits.
      const zz = Math.sqrt((WGS84.f >= 0 ? E4A - p : p) / E2M);
      const xx = Math.sqrt(WGS84.f < 0 ? E4A - p : p);
      const h = hypot(zz, xx);
      sinPhi = zz / h;
      cosPhi = xx / h;
      if (z < 0) sinPhi = -sinPhi; // for tiny negative Z, not for prolate
      distance = -WGS84.a * (WGS84.f >= 0 ? E2M : 1) * h / E2A;
    }
  }
  if (!Number.isFinite(distance)) {
    throw new ConvertToolsError("INVALID_NUMBER", "X, Y and Z are too large for a finite height.");
  }
  return {
    latitude: atan2d(sinPhi, cosPhi),
    longitude: atan2d(sinLambda, cosLambda),
    height: distance,
  };
}
