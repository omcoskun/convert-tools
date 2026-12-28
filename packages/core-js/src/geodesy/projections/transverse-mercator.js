// Transverse Mercator (Gauss-Krüger) on any ellipsoid of revolution with any
// scale on the central meridian.
//
// Krüger's series to sixth order in the third flattening n, as given by
// C. F. F. Karney, "Transverse Mercator with an accuracy of a few nanometers",
// J. Geodesy 85(8), 475–485 (2011), arXiv:1002.1417. Within 3900 km of the
// central meridian the series error is below 5 nm; forward and inverse are both
// closed-form (no iteration other than Newton's method for the conformal
// latitude).
//
// The handling of signs and of the far side of the Earth, and the meridian
// convergence and scale, are ported from GeographicLib 2.7
// (TransverseMercator::Forward, src/TransverseMercator.cpp,
// https://github.com/geographiclib/geographiclib; MIT/X11 licence). Changes:
// plain functions, and the sums are added up term by term instead of with
// Clenshaw's method.
//
// Copyright (c) Charles Karney (2008-2023) <karney@alum.mit.edu> and licensed
// under the MIT/X11 License. For more information, see
// https://geographiclib.sourceforge.io/

import {
  angDiff,
  angNormalize,
  atan2d,
  atand,
  sincosd,
} from "../core/angles.js";
import {
  conformalTangent,
  inverseConformalTangent,
  polarConformalConstant,
} from "../core/ellipsoid.js";

function polynomial(coefficients, x) {
  // coefficients[k] multiplies x^k
  let result = 0;
  for (let k = coefficients.length - 1; k >= 0; k -= 1) {
    result = result * x + coefficients[k];
  }
  return result;
}

const isNegative = (value) => value < 0 || Object.is(value, -0);

/**
 * @typedef {object} TransverseMercator
 * @property {(centralLongitude: number, latitude: number, longitude: number) =>
 *   { x: number, y: number }} forward easting and northing in metres without
 *   false origin
 * @property {(centralLongitude: number, x: number, y: number) =>
 *   { latitude: number, longitude: number }} inverse
 * @property {(centralLongitude: number, latitude: number, longitude: number) =>
 *   { x: number, y: number, convergence: number, scale: number }} factors the
 *   position of forward, the bearing of grid north in degrees clockwise from
 *   true north, and the point scale
 */

/**
 * @param {ReturnType<typeof import("../core/ellipsoid.js").ellipsoidConstants>} ellipsoid
 * @param {number} centralScale scale on the central meridian
 * @returns {TransverseMercator}
 */
export function transverseMercator(ellipsoid, centralScale) {
  const { a, e2, n } = ellipsoid;

  // Karney (2011) Eq. 29: A = a / (1 + n) · (1 + n²/4 + n⁴/64 + n⁶/256 + …)
  const rectifyingRadius =
    (a / (1 + n)) * polynomial([1, 0, 1 / 4, 0, 1 / 64, 0, 1 / 256], n);
  const radius = rectifyingRadius * centralScale;

  // Karney (2011) Eq. 35, terms through n⁶. alpha[j] = α_j.
  const alpha = [
    0,
    polynomial([0, 1 / 2, -2 / 3, 5 / 16, 41 / 180, -127 / 288, 7891 / 37800], n),
    polynomial([0, 0, 13 / 48, -3 / 5, 557 / 1440, 281 / 630, -1983433 / 1935360], n),
    polynomial([0, 0, 0, 61 / 240, -103 / 140, 15061 / 26880, 167603 / 181440], n),
    polynomial([0, 0, 0, 0, 49561 / 161280, -179 / 168, 6601661 / 7257600], n),
    polynomial([0, 0, 0, 0, 0, 34729 / 80640, -3418889 / 1995840], n),
    polynomial([0, 0, 0, 0, 0, 0, 212378941 / 319334400], n),
  ];

  // Karney (2011) Eq. 36, terms through n⁶. beta[j] = β_j.
  const beta = [
    0,
    polynomial([0, 1 / 2, -2 / 3, 37 / 96, -1 / 360, -81 / 512, 96199 / 604800], n),
    polynomial([0, 0, 1 / 48, 1 / 15, -437 / 1440, 46 / 105, -1118711 / 3870720], n),
    polynomial([0, 0, 0, 17 / 480, -37 / 840, -209 / 4480, 5569 / 90720], n),
    polynomial([0, 0, 0, 0, 4397 / 161280, -11 / 504, -830251 / 7257600], n),
    polynomial([0, 0, 0, 0, 0, 4583 / 161280, -108847 / 3991680], n),
    polynomial([0, 0, 0, 0, 0, 0, 20648693 / 638668800], n),
  ];

  /**
   * The point moved into the quarter 0 ≤ φ ≤ 90°, 0 ≤ λ ≤ 90° from the central
   * meridian, and its Gauss-Schreiber coordinates ξ′, η′ (Karney 2011, Eq. 10).
   */
  function gaussSchreiber(centralLongitude, latitude, longitude) {
    let lat = latitude;
    let lon = angDiff(centralLongitude, longitude);
    let latitudeSign = isNegative(lat) ? -1 : 1;
    const longitudeSign = isNegative(lon) ? -1 : 1;
    lat *= latitudeSign;
    lon *= longitudeSign;
    const backside = lon > 90;
    if (backside) {
      if (lat === 0) latitudeSign = -1;
      lon = 180 - lon;
    }

    const [sinPhi, cosPhi] = sincosd(lat);
    const [sinLambda, cosLambda] = sincosd(lon);
    const pole = lat === 90;
    const taup = pole ? Infinity : conformalTangent(sinPhi / cosPhi, ellipsoid);
    return {
      latitudeSign, longitudeSign, backside, pole, lon, sinPhi, cosPhi, sinLambda, cosLambda, taup,
      xip: pole ? Math.PI / 2 : Math.atan2(taup, cosLambda),
      etap: pole ? 0 : Math.asinh(sinLambda / Math.hypot(taup, cosLambda)),
    };
  }

  /** Karney (2011), Sect. 2. */
  function forward(centralLongitude, latitude, longitude) {
    const point = gaussSchreiber(centralLongitude, latitude, longitude);
    const { xip, etap } = point;

    // Eq. 11
    let xi = xip;
    let eta = etap;
    for (let j = 1; j <= 6; j += 1) {
      xi += alpha[j] * Math.sin(2 * j * xip) * Math.cosh(2 * j * etap);
      eta += alpha[j] * Math.cos(2 * j * xip) * Math.sinh(2 * j * etap);
    }
    return position(point, xi, eta);
  }

  /** Karney (2011), Eq. 13. */
  function position({ latitudeSign, longitudeSign, backside }, xi, eta) {
    return {
      x: radius * eta * longitudeSign,
      y: radius * (backside ? Math.PI - xi : xi) * latitudeSign,
    };
  }

  /** Karney (2011), Sect. 3. */
  function inverse(centralLongitude, x, y) {
    let xi = y / radius;
    let eta = x / radius;
    const xiSign = isNegative(xi) ? -1 : 1;
    const etaSign = isNegative(eta) ? -1 : 1;
    xi *= xiSign;
    eta *= etaSign;
    const backside = xi > Math.PI / 2;
    if (backside) xi = Math.PI - xi;

    // Eq. 15
    let xip = xi;
    let etap = eta;
    for (let j = 1; j <= 6; j += 1) {
      xip -= beta[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
      etap -= beta[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    }

    // Eqs. 18–19 and Newton's method for tan(φ)
    const s = Math.sinh(etap);
    const c = Math.max(0, Math.cos(xip));
    const r = Math.hypot(s, c);
    let latitude;
    let longitude;
    if (r !== 0) {
      longitude = atan2d(s, c);
      latitude = atand(inverseConformalTangent(Math.sin(xip) / r, ellipsoid));
    } else {
      latitude = 90;
      longitude = 0;
    }
    latitude *= xiSign;
    if (backside) longitude = 180 - longitude;
    longitude *= etaSign;
    return {
      latitude,
      longitude: angNormalize(longitude + centralLongitude),
    };
  }

  const polarScale = polarConformalConstant(ellipsoid);

  function factors(centralLongitude, latitude, longitude) {
    const point = gaussSchreiber(centralLongitude, latitude, longitude);
    const { xip, etap, latitudeSign, longitudeSign, backside, pole, sinPhi, cosPhi, sinLambda, cosLambda, taup } = point;
    // Convergence and scale of the Gauss-Schreiber projection; the first is
    // Krüger (1912), p. 22, Eq. 44.
    let convergence = point.lon;
    let scale = polarScale; // at a pole
    if (!pole) {
      convergence = atan2d(sinLambda * taup, cosLambda * Math.hypot(1, taup));
      scale = (Math.sqrt(1 - e2 + e2 * cosPhi * cosPhi) * Math.hypot(1, sinPhi / cosPhi)) / Math.hypot(taup, cosLambda);
    }

    // dζ/dζ′ = 1 + Σ 2j α_j cos(2j ζ′) with ζ = ξ + iη takes both to
    // Gauss-Krüger; the imaginary part has GeographicLib's sign. ξ and η are
    // those of forward: the same sines and cosines give them.
    let xi = xip;
    let eta = etap;
    let real = 1;
    let imaginary = 0;
    for (let j = 1; j <= 6; j += 1) {
      const sin = Math.sin(2 * j * xip);
      const cos = Math.cos(2 * j * xip);
      const sinh = Math.sinh(2 * j * etap);
      const cosh = Math.cosh(2 * j * etap);
      xi += alpha[j] * sin * cosh;
      eta += alpha[j] * cos * sinh;
      real += 2 * j * alpha[j] * cos * cosh;
      imaginary -= 2 * j * alpha[j] * sin * sinh;
    }
    convergence -= atan2d(imaginary, real);
    if (backside) convergence = 180 - convergence;
    return {
      ...position(point, xi, eta),
      // + 0 turns -0 into 0.
      convergence: angNormalize(convergence * latitudeSign * longitudeSign) + 0,
      scale: scale * (rectifyingRadius / a) * Math.hypot(real, imaginary) * centralScale,
    };
  }

  return Object.freeze({ forward, inverse, factors });
}
