// Geodetic <-> Earth-Centred Earth-Fixed (ECEF) Cartesian coordinates on any
// ellipsoid of revolution. The callers check their arguments.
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
// geographiclib; MIT/X11 licence). Changes: plain exported functions,
// this library's degree-based sincosd/atan2d helpers, no rotation matrix.
//
// Copyright (c) Charles Karney (2008-2022) <karney@alum.mit.edu> and licensed
// under the MIT/X11 License. For more information, see
// https://geographiclib.sourceforge.io/

import { atan2d, sincosd } from "./angles.js";
import { ConvertToolsError } from "../../errors.js";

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
 * @param {{ a: number, e2: number }} ellipsoid from ellipsoidConstants
 * @param {number} latitude degrees
 * @param {number} longitude degrees
 * @param {number} height metres
 * @returns {{ x: number, y: number, z: number }} metres
 */
export function toGeocentric({ a, e2 }, latitude, longitude, height) {
  const [sinPhi, cosPhi] = sincosd(latitude);
  const [sinLambda, cosLambda] = sincosd(longitude);
  const n = a / Math.sqrt(1 - e2 * sinPhi * sinPhi);
  const z = ((1 - e2) * n + height) * sinPhi;
  const x = (n + height) * cosPhi * cosLambda;
  const y = (n + height) * cosPhi * sinLambda;
  return { x, y, z };
}

/**
 * The solution with the smallest |height|; see ecefToGeodetic.
 * @param {{ a: number, f: number, e2: number }} ellipsoid from ellipsoidConstants
 * @param {number} x metres
 * @param {number} y metres
 * @param {number} z metres
 * @returns {{ latitude: number, longitude: number, height: number }}
 */
export function fromGeocentric({ a, f, e2 }, x, y, z) {
  const e2m = 1 - e2;
  const e2a = Math.abs(e2);
  const e4a = e2 * e2;

  // GeographicLib Geocentric::IntReverse (Vermeille 2011, Karney's changes).
  let radius = hypot(x, y);
  let sinLambda = radius !== 0 ? y / radius : 0;
  let cosLambda = radius !== 0 ? x / radius : 1;
  let distance = hypot(radius, z); // distance to the centre
  let sinPhi;
  let cosPhi;
  if (distance > (2 * a) / Number.EPSILON) {
    // More than 12 million light years away: treat the earth as a point and
    // the distance above as the height. Scaling by 2 avoids overflow when
    // X and Y are finite but their hypot overflows.
    radius = hypot(x / 2, y / 2);
    sinLambda = radius !== 0 ? y / 2 / radius : 0;
    cosLambda = radius !== 0 ? x / 2 / radius : 1;
    const h = hypot(z / 2, radius);
    sinPhi = z / 2 / h;
    cosPhi = radius / h;
  } else if (e4a === 0) {
    // Spherical case. The origin maps to the north pole, as for an ellipsoid.
    const h = hypot(distance === 0 ? 1 : z, radius);
    sinPhi = (distance === 0 ? 1 : z) / h;
    cosPhi = radius / h;
    distance -= a;
  } else {
    // Prolate spheroids are handled by swapping radius and z here and by
    // switching the arguments to atan2 at the end.
    const scaledRadius = radius / a;
    const scaledZ = z / a;
    let p = scaledRadius * scaledRadius;
    let q = e2m * scaledZ * scaledZ;
    const r = (p + q - e4a) / 6;
    if (f < 0) {
      [p, q] = [q, p];
    }
    if (!(e4a * q === 0 && r <= 0)) {
      // Avoid division by zero when r = 0 by multiplying the equations for s
      // and t by r^3 and r, respectively.
      const s = (e4a * p * q) / 4; // s = r^3 * s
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
      const v = Math.sqrt(u * u + e4a * q); // guaranteed positive
      // Avoid loss of accuracy when u < 0. Underflow does not occur in
      // e4 * q / (v - u) because u ~ e^4 when q is small and u < 0.
      const uv = u < 0 ? (e4a * q) / (v - u) : u + v;
      // Guard against w going negative due to roundoff in uv - q.
      const w = Math.max(0, (e2a * (uv - q)) / (2 * v));
      // Rearrange k to avoid cancellation. Division by 0 is impossible because
      // uv > 0 and w >= 0.
      const k = uv / (Math.sqrt(uv + w * w) + w);
      const k1 = f >= 0 ? k : k - e2;
      const k2 = f >= 0 ? k + e2 : k;
      const d = (k1 * radius) / k2;
      const h = hypot(z / k1, radius / k2);
      sinPhi = z / k1 / h;
      cosPhi = radius / k2 / h;
      distance = (1 - e2m / k1) * hypot(d, z);
    } else {
      // e4 * q == 0 && r <= 0: k = 0 on the equatorial plane (oblate) and
      // k + e^2 = 0 on the rotation axis (prolate), so take the limits.
      const zz = Math.sqrt((f >= 0 ? e4a - p : p) / e2m);
      const xx = Math.sqrt(f < 0 ? e4a - p : p);
      const h = hypot(zz, xx);
      sinPhi = zz / h;
      cosPhi = xx / h;
      if (z < 0) sinPhi = -sinPhi; // for tiny negative Z, not for prolate
      distance = -a * (f >= 0 ? e2m : 1) * h / e2a;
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
