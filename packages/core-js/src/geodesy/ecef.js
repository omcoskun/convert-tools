// WGS 84 geodetic <-> Earth-Centred Earth-Fixed (ECEF) Cartesian coordinates:
// the public functions. The formulas are in core/geocentric.js.

import { WGS84_DERIVED } from "./core/ellipsoid.js";
import { isNamedPoint, requireNamedPoint } from "./core/arguments.js";
import { fromGeocentric, toGeocentric } from "./core/geocentric.js";
import { geodeticFromValues, parseMetres } from "./core/numbers.js";

/**
 * Converts geodetic coordinates on the WGS 84 ellipsoid to ECEF Cartesian
 * coordinates in metres.
 *
 * Call it with one object, geodeticToEcef({ latitude, longitude, height }):
 * its order cannot be mistaken. Without `height` the point is on the
 * ellipsoid; other properties are ignored, except a `crs` that is not WGS 84.
 *
 * @param {number | string | import("../types.js").GeoPointWithHeight} latitudeValue
 *   degrees, -90 … 90, or the point
 * @param {number | string} [longitudeValue] degrees, -180 … 180; not used with
 *   a point
 * @param {number | string} [heightValue=0] ellipsoidal height in metres; not
 *   used with a point
 * @returns {import("../types.js").EcefCoordinate} x, y, z in metres
 * @throws {import("../errors.js").ConvertToolsError} INVALID_NUMBER,
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE; for a point also
 *   INVALID_ARGUMENT and UNSUPPORTED_CRS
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
  const { latitude, longitude, height } = geodeticFromValues(latitudeValue, longitudeValue, heightValue);
  return toGeocentric(WGS84_DERIVED, latitude, longitude, height);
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
  return fromGeocentric(WGS84_DERIVED, x, y, z);
}
