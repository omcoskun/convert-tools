import { ConvertToolsError } from "../../errors.js";
import { checkOptions, readPoint } from "./arguments.js";
import { inverseGeodesic, pointsAlongGeodesic } from "./geodesic.js";

const DEFAULT_MAX_SEGMENT_METRES = 25000;
const DEFAULT_MAX_POINTS = 2049;
const MAX_POINTS_LIMIT = 10001;
const PATH_OPTIONS = ["maxSegmentMetres", "maxPoints"];

function freezePoint(point) {
  return Object.freeze({
    latitude: point.latitude,
    longitude: point.longitude,
  });
}

/**
 * Samples the same shortest geodesic returned by inverseGeodesic.
 * The vertices are intended for rendering; they never replace the measured
 * distance returned by the inverse solution.
 * @param {import("../../types.js").GeoPoint} startValue
 * @param {import("../../types.js").GeoPoint} endValue
 * @param {import("../../types.js").GeodesicPathOptions} [options] the ellipsoid
 *   as in inverseGeodesic, with the same accuracy for a large flattening
 * @returns {import("../../types.js").GeodesicPath}
 * @throws {import("../../errors.js").ConvertToolsError} INVALID_ARGUMENT,
 *   INVALID_NUMBER, LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE
 */
export function sampleGeodesicPath(startValue, endValue, options = {}) {
  checkOptions(options, PATH_OPTIONS);

  const {
    maxSegmentMetres = DEFAULT_MAX_SEGMENT_METRES,
    maxPoints = DEFAULT_MAX_POINTS,
    ...geodesicOptions
  } = options;

  if (!Number.isFinite(maxSegmentMetres) || maxSegmentMetres <= 0) {
    throw new ConvertToolsError("INVALID_ARGUMENT", "maxSegmentMetres must be finite and greater than zero.");
  }
  if (
    !Number.isInteger(maxPoints) ||
    maxPoints < 2 ||
    maxPoints > MAX_POINTS_LIMIT
  ) {
    throw new ConvertToolsError("INVALID_ARGUMENT",
      `maxPoints must be an integer between 2 and ${MAX_POINTS_LIMIT}.`,
    );
  }

  const start = readPoint(startValue, "start");
  const end = readPoint(endValue, "end");
  const measurement = inverseGeodesic(start, end, geodesicOptions);

  if (measurement.distanceMetres === 0) {
    return Object.freeze({
      ...measurement,
      points: Object.freeze([freezePoint(start)]),
      segmentCount: 0,
      sampledMaximumSegmentMetres: 0,
    });
  }

  const requestedSegmentCount = Math.max(
    1,
    Math.ceil(measurement.distanceMetres / maxSegmentMetres),
  );
  const segmentCount = Math.min(requestedSegmentCount, maxPoints - 1);
  const distances = [];
  for (let index = 1; index < segmentCount; index += 1) {
    distances.push((measurement.distanceMetres * index) / segmentCount);
  }
  const between = pointsAlongGeodesic(
    start,
    measurement.initialBearingDegrees,
    distances,
    geodesicOptions,
  );
  const points = [start, ...between, end].map(freezePoint);

  return Object.freeze({
    ...measurement,
    points: Object.freeze(points),
    segmentCount,
    sampledMaximumSegmentMetres:
      measurement.distanceMetres / segmentCount,
  });
}
