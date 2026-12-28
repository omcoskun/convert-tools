// UTM and UPS on WGS 84.
//
// UTM is the transverse Mercator projection of transverse-mercator.js with
// k0 = 0.9996. UPS is the polar stereographic projection with k0 = 0.994. Zone
// selection follows NGA.SIG.0012 and matches GeographicLib's
// UTMUPS::StandardZone, including longitude +180° belonging to zone 1.

import {
  angNormalize,
  atan2d,
  atand,
  sincosd,
  tand,
} from "../core/angles.js";
import {
  WGS84,
  WGS84_DERIVED,
  conformalTangent,
  inverseConformalTangent,
  polarConformalConstant,
} from "../core/ellipsoid.js";
import {
  gridMetres,
  isNamedPoint,
  namedPointValues,
  requireHemisphereFlag,
  requireNamedPoint,
  requireOptions,
} from "../core/arguments.js";
import { validatePoint } from "../core/numbers.js";
import { transverseMercator } from "./transverse-mercator.js";
import { ConvertToolsError } from "../../errors.js";

const UTM_FALSE_EASTING = 500000;
const UTM_FALSE_NORTHING = 10000000;
const UPS_FALSE_ORIGIN = 2000000;
const UTM_LATITUDE_SLACK = 1e-9; // degrees
// A point at 80°S or 84°N written with millimetres lies up to 0.5 mm beyond it.
const UTM_INVERSE_SLACK = 1e-8; // degrees
const UTM_GRID_SLACK = 1e-6; // metres

const UTM = transverseMercator(WGS84_DERIVED, WGS84.utmScale);

const isNegative = (value) => value < 0 || Object.is(value, -0);

/**
 * MGRS/UTM latitude band index in [-10, 9] (C = -10 … X = 9).
 * @param {number} latitude degrees
 * @returns {number}
 */
export function latitudeBandIndex(latitude) {
  const integerLatitude = Math.floor(latitude);
  return Math.max(-10, Math.min(9, Math.trunc((integerLatitude + 80) / 8) - 10));
}

/**
 * Standard UTM zone for a point, or 0 where UPS applies (latitude below 80°S
 * or at/above 84°N). Includes the Norway (32V) and Svalbard (31X–37X)
 * exceptions; longitude +180° belongs to zone 1.
 * @param {number} latitude
 * @param {number} longitude
 * @returns {number}
 */
export function standardUtmZone(latitude, longitude) {
  validatePoint(latitude, longitude);
  if (!(latitude >= -80 && latitude < 84)) return 0;
  let integerLongitude = Math.floor(angNormalize(longitude));
  if (integerLongitude === 180) integerLongitude = -180;
  let zone = Math.trunc((integerLongitude + 186) / 6);
  const band = latitudeBandIndex(latitude);
  if (band === 7 && zone === 31 && integerLongitude >= 3) {
    zone = 32;
  } else if (band === 9 && integerLongitude >= 0 && integerLongitude < 42) {
    zone = 2 * Math.trunc((integerLongitude + 183) / 12) + 1;
  }
  return zone;
}

/**
 * @param {number} zone UTM zone 1–60
 * @returns {number} central meridian in degrees
 */
export function centralMeridian(zone) {
  if (!Number.isInteger(zone) || zone < 1 || zone > 60) {
    throw new ConvertToolsError("INVALID_ZONE", "UTM zone must be an integer from 1 to 60.");
  }
  return zone * 6 - 183;
}

/**
 * True when a projected point lies on the 1 000 km × 10 000 km UTM grid
 * (with a micrometre of slack). Written as a single conjunction so that NaN
 * and the infinities are rejected.
 * @param {number} easting metres
 * @param {number} northing metres
 * @returns {boolean}
 */
function isInsideUtmGrid(easting, northing) {
  return (
    easting >= -UTM_GRID_SLACK &&
    easting <= 1000000 + UTM_GRID_SLACK &&
    northing >= -UTM_GRID_SLACK &&
    northing <= 10000000 + UTM_GRID_SLACK
  );
}

/**
 * UTM forward projection in the standard zone or a requested zone. The zone
 * is accepted when the projected point falls on its grid, as in GeographicLib;
 * there is no separate limit on the longitude distance to the central meridian.
 * @param {number} latitude degrees, −80 … 84
 * @param {number} longitude degrees
 * @param {number} [requestedZone] 1–60
 * @param {boolean} [requestedNorth] hemisphere of the false northing; defaults
 *   to the sign bit of the latitude (so −0 is south). The equator may be
 *   written in either hemisphere.
 * @returns {{zone: number, north: boolean, easting: number, northing: number}}
 */
export function utmForward(latitude, longitude, requestedZone, requestedNorth) {
  const { zone, north } = utmZoneOf(latitude, longitude, requestedZone, requestedNorth);
  return utmGridPoint(zone, north, UTM.forward(centralMeridian(zone), latitude, longitude));
}

/** Zone and hemisphere of a point for UTM; see {@link utmForward}. */
function utmZoneOf(latitude, longitude, requestedZone, requestedNorth) {
  validatePoint(latitude, longitude);
  if (latitude < -80 - UTM_LATITUDE_SLACK || latitude > 84 + UTM_LATITUDE_SLACK) {
    throw new ConvertToolsError("OUTSIDE_UTM_DOMAIN", "UTM is defined between 80°S and 84°N.");
  }
  const zone =
    requestedZone == null ? standardUtmZone(latitude, longitude) : requestedZone;
  if (zone === 0) throw new ConvertToolsError("OUTSIDE_UTM_DOMAIN", "UTM is defined between 80°S and 84°N.");
  const north = requestedNorth == null ? !isNegative(latitude) : requestedNorth;
  if (
    (north && latitude < -UTM_LATITUDE_SLACK) ||
    (!north && latitude > UTM_LATITUDE_SLACK)
  ) {
    throw new ConvertToolsError("OUTSIDE_UTM_DOMAIN", "Latitude is in the other UTM hemisphere.");
  }
  return { zone, north };
}

/** Grid coordinates of a projected point, which must lie on the grid. */
function utmGridPoint(zone, north, { x, y }) {
  const easting = x + UTM_FALSE_EASTING;
  const northing = y + (north ? 0 : UTM_FALSE_NORTHING);
  if (!isInsideUtmGrid(easting, northing)) {
    throw new ConvertToolsError("OUTSIDE_UTM_DOMAIN", "Point projects outside the UTM grid of the selected zone.");
  }
  return { zone, north, easting, northing };
}

/**
 * @typedef {object} UtmInverseOptions
 * @property {boolean} [latitudeLimit=true] false skips the 80°S…84°N check on
 *   the result, for MGRS squares that reach beyond the UTM latitude bands
 */

/**
 * UTM inverse projection.
 * @param {number} zone 1–60
 * @param {boolean} north hemisphere of the false northing
 * @param {number} easting metres, 0 … 1 000 000
 * @param {number} northing metres, 0 … 10 000 000
 * @param {UtmInverseOptions} [options]
 * @returns {{latitude: number, longitude: number}}
 */
export function utmInverse(zone, north, easting, northing, options = {}) {
  const lon0 = centralMeridian(zone);
  if (!isInsideUtmGrid(easting, northing)) {
    throw new ConvertToolsError("GRID_COORDINATE_OUT_OF_RANGE", "UTM easting or northing is outside the supported range.");
  }
  const point = UTM.inverse(
    lon0,
    easting - UTM_FALSE_EASTING,
    northing - (north ? 0 : UTM_FALSE_NORTHING),
  );
  if (
    options.latitudeLimit !== false &&
    (point.latitude < -80 - UTM_INVERSE_SLACK ||
      point.latitude > 84 + UTM_INVERSE_SLACK)
  ) {
    throw new ConvertToolsError("GRID_COORDINATE_OUT_OF_RANGE", "UTM grid point is outside 80°S to 84°N.");
  }
  return validatePoint(point.latitude, point.longitude);
}

const POLAR_SCALE = (2 * WGS84.upsScale * WGS84.a) / polarConformalConstant(WGS84_DERIVED);

/**
 * UPS forward projection (polar stereographic, k0 = 0.994).
 * @param {number} latitude degrees, within 30° of the selected pole
 * @param {number} longitude degrees
 * @param {boolean} [requestedNorth] defaults to the sign bit of the latitude
 *   (so −0 is south)
 * @returns {{zone: 0, north: boolean, easting: number, northing: number}}
 */
export function upsForward(latitude, longitude, requestedNorth) {
  validatePoint(latitude, longitude);
  const north = requestedNorth == null ? !isNegative(latitude) : requestedNorth;
  if ((north && latitude < UPS_LIMIT_LATITUDE) || (!north && latitude > -UPS_LIMIT_LATITUDE)) {
    throw new ConvertToolsError("OUTSIDE_UPS_DOMAIN", "UPS coordinates must be within 30° of the selected pole.");
  }
  const rho = polarRadius(north ? latitude : -latitude);
  const [sinLambda, cosLambda] = sincosd(longitude);
  return {
    zone: 0,
    north,
    easting: UPS_FALSE_ORIGIN + rho * sinLambda,
    northing: UPS_FALSE_ORIGIN + (north ? -rho : rho) * cosLambda,
  };
}

/**
 * Convergence and scale of UPS; at a pole the convergence follows from the
 * longitude written. Port of GeographicLib 2.7, PolarStereographic::Forward
 * (src/PolarStereographic.cpp; MIT/X11 licence, Copyright (c) Charles Karney
 * 2008-2022).
 */
function upsFactors(latitude, longitude, north) {
  const lat = north ? latitude : -latitude;
  const secant = Math.hypot(1, tand(lat));
  const { a, e2 } = WGS84_DERIVED;
  return {
    // + 0 turns -0 into 0.
    convergence: angNormalize(north ? longitude : -longitude) + 0,
    scale: lat === 90
      ? WGS84.upsScale
      : (polarRadius(lat) / a) * secant * Math.sqrt(1 - e2 + e2 / (secant * secant)),
  };
}

function polarRadius(latitude) {
  const taup = conformalTangent(tand(latitude));
  const rho = Math.hypot(1, taup) + Math.abs(taup);
  return POLAR_SCALE * (taup >= 0 ? (latitude !== 90 ? 1 / rho : 0) : rho);
}

// UPS is defined here within 30° of the pole (EPSG:5041/5042 area of use).
// The inverse accepts grid points up to 1 µm beyond that circle so that a
// forward-projected point on the 60° boundary survives the rounding of its
// false-origin addition.
const UPS_LIMIT_LATITUDE = 60;
const UPS_MAXIMUM_RADIUS = polarRadius(UPS_LIMIT_LATITUDE) + 1e-6;

/**
 * UPS inverse projection.
 * @param {boolean} north
 * @param {number} easting metres
 * @param {number} northing metres; together with easting within the 60°
 *   latitude circle around the pole
 * @returns {{latitude: number, longitude: number}}
 */
export function upsInverse(north, easting, northing) {
  if (!Number.isFinite(easting) || !Number.isFinite(northing)) {
    throw new ConvertToolsError("GRID_COORDINATE_OUT_OF_RANGE", "UPS easting or northing is outside the supported range.");
  }
  const x = easting - UPS_FALSE_ORIGIN;
  const y = northing - UPS_FALSE_ORIGIN;
  const rho = Math.hypot(x, y);
  if (!(rho <= UPS_MAXIMUM_RADIUS)) {
    throw new ConvertToolsError("GRID_COORDINATE_OUT_OF_RANGE", "UPS easting or northing is outside the supported range.");
  }
  const t = rho !== 0 ? rho / POLAR_SCALE : Number.EPSILON ** 2;
  const taup = (1 / t - t) / 2;
  const tau = inverseConformalTangent(taup);
  const latitude = (north ? 1 : -1) * atand(tau);
  const longitude = atan2d(x, north ? -y : y);
  return validatePoint(latitude, longitude);
}

/**
 * Projects a point to UTM, or to UPS where UTM does not apply.
 *
 * Call it with one object, utmUpsForward({ latitude, longitude }): its order
 * cannot be mistaken. Only latitude and longitude are used: a point from
 * fromUtmUps or fromMgrs is projected again, into its standard zone, and
 * whole metres can come back a few nanometres off. The numbers it was entered
 * with are in its `sourceGrid`.
 * @param {number | import("../../types.js").Wgs84Point} latitude degrees, or
 *   the point
 * @param {number} [longitude] degrees; not used with a point
 * @returns {import("../../types.js").GridCoordinate} zone 0 means UPS
 * @throws {import("../../errors.js").ConvertToolsError} LATITUDE_OUT_OF_RANGE,
 *   LONGITUDE_OUT_OF_RANGE; for a point also INVALID_ARGUMENT, INVALID_NUMBER
 *   (text) and UNSUPPORTED_CRS (a `crs` other than WGS 84)
 */
export function utmUpsForward(latitude, longitude) {
  if (isNamedPoint(latitude)) {
    requireNamedPoint(latitude, arguments, 1);
    const point = namedPointValues(latitude);
    return project(point.latitude, point.longitude);
  }
  return project(latitude, longitude);
}

function project(latitude, longitude) {
  const zone = standardUtmZone(latitude, longitude);
  return zone === 0
    ? upsForward(latitude, longitude)
    : utmForward(latitude, longitude, zone);
}

/**
 * Meridian convergence and point scale of the UTM or UPS grid at a point.
 *
 * The convergence is the bearing of grid north, clockwise from true north:
 * grid bearing = true bearing - convergence. The scale is grid length / length
 * on the ellipsoid for a short line at the point, in every direction. At a pole
 * true north is that of the longitude written.
 * @param {import("../../types.js").Wgs84Point} point only latitude and
 *   longitude are used, as in {@link utmUpsForward}: a point from fromUtmUps is
 *   taken in its standard zone unless `options.zone` names another
 * @param {import("../../types.js").GridFactorsOptions} [options] `zone`: 1–60,
 *   or 0 for UPS; without it the standard zone
 * @returns {import("../../types.js").GridFactors} zone 0 means UPS
 * @throws {import("../../errors.js").ConvertToolsError} INVALID_ARGUMENT,
 *   UNSUPPORTED_CRS (a `crs` other than WGS 84), INVALID_NUMBER,
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE, INVALID_ZONE; for a point
 *   that the zone cannot hold OUTSIDE_UTM_DOMAIN or OUTSIDE_UPS_DOMAIN
 * @example
 * gridFactors({ latitude: 39.933365, longitude: 32.859742 })
 * // { zone: 36, north: true, convergenceDegrees: -0.0900311…, scale: 0.9996017… }
 */
export function gridFactors(point, options = {}) {
  if (!isNamedPoint(point)) {
    throw new ConvertToolsError("INVALID_ARGUMENT", "The point must be a { latitude, longitude } object.");
  }
  requireNamedPoint(point, arguments, 2);
  requireOptions(options, ["zone"]);
  const { latitude, longitude } = namedPointValues(point);
  const zone = options.zone === undefined ? standardUtmZone(latitude, longitude) : options.zone;
  if (!Number.isInteger(zone)) {
    throw new ConvertToolsError("INVALID_ZONE", "options.zone must be an integer: 1 to 60, or 0 for UPS.");
  }
  if (zone === 0) {
    const { north } = upsForward(latitude, longitude);
    return factorsOf(0, north, upsFactors(latitude, longitude, north));
  }
  const { north } = utmZoneOf(latitude, longitude, zone);
  const projected = UTM.factors(centralMeridian(zone), latitude, longitude);
  utmGridPoint(zone, north, projected); // refuses a point outside the grid of the zone
  return factorsOf(zone, north, projected);
}

function factorsOf(zone, north, { convergence, scale }) {
  return { zone, north, convergenceDegrees: convergence, scale };
}

/**
 * Inverse of {@link utmUpsForward}.
 * @param {number} zone 0 for UPS, otherwise 1–60
 * @param {boolean} north true or false; a letter is refused. In fromUtmUps,
 *   which takes "N" or "S", S means south, not latitude band S.
 * @param {number | string} easting metres
 * @param {number | string} northing metres
 * @param {UtmInverseOptions} [options] passed on to {@link utmInverse}
 * @returns {{latitude: number, longitude: number}}
 * @throws {import("../../errors.js").ConvertToolsError} INVALID_ZONE,
 *   INVALID_HEMISPHERE, INVALID_NUMBER, GRID_COORDINATE_OUT_OF_RANGE,
 *   INVALID_ARGUMENT
 */
export function utmUpsInverse(zone, north, easting, northing, options = {}) {
  requireHemisphereFlag(north);
  const x = gridMetres(easting, "Easting");
  const y = gridMetres(northing, "Northing");
  requireOptions(options, ["latitudeLimit"]);
  if (options.latitudeLimit !== undefined && typeof options.latitudeLimit !== "boolean") {
    throw new ConvertToolsError("INVALID_ARGUMENT", "options.latitudeLimit must be true or false.");
  }
  return zone === 0
    ? upsInverse(north, x, y)
    : utmInverse(zone, north, x, y, options);
}
