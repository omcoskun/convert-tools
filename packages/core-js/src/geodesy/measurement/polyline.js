import { ConvertToolsError } from "../../errors.js";
import { readPoint } from "./arguments.js";
import { inverseGeodesic, readGeodesicOptions } from "./geodesic.js";

function compensatedSum(values) {
  let sum = 0;
  let compensation = 0;

  for (const value of values) {
    const next = sum + value;
    compensation +=
      Math.abs(sum) >= Math.abs(value)
        ? sum - next + value
        : value - next + sum;
    sum = next;
  }

  return sum + compensation;
}

/**
 * Sum of the ellipsoidal segment lengths of a polyline.
 * @param {readonly import("../../types.js").GeoPoint[]} points
 * @param {import("../../types.js").GeodesicOptions} [options] as in
 *   inverseGeodesic, with the same accuracy for a large flattening
 * @returns {import("../../types.js").PolylineMeasurement} length 0 without
 *   segments for zero or one point
 * @throws {import("../../errors.js").ConvertToolsError} INVALID_ARGUMENT,
 *   INVALID_NUMBER, LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE
 */
export function measureGeodesicPolyline(points, options = {}) {
  if (!Array.isArray(points)) {
    throw new ConvertToolsError("INVALID_ARGUMENT", "points must be an array.");
  }

  if (points.length < 2) {
    // No segment to measure, but wrong input must not pass as a length of 0.
    if (points.length === 1) readPoint(points[0], "points[0]");
    return Object.freeze({
      distanceMetres: 0,
      segmentCount: 0,
      ellipsoid: readGeodesicOptions(options).id,
      algorithm: "ellipsoidal-segments",
      segments: Object.freeze([]),
    });
  }

  const segments = [];
  for (let index = 1; index < points.length; index += 1) {
    segments.push(inverseGeodesic(points[index - 1], points[index], options));
  }

  return Object.freeze({
    distanceMetres: compensatedSum(
      segments.map((segment) => segment.distanceMetres),
    ),
    segmentCount: segments.length,
    ellipsoid: segments[0].ellipsoid,
    algorithm: "ellipsoidal-segments",
    segments: Object.freeze(segments),
  });
}
