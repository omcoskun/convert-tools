// Transformation of positions with named coordinates between any two CRSs of
// the catalogue. No formula of its own: UTM, UPS and Web Mercator are those of
// transformCrs, EPSG:4979 <-> EPSG:4978 is the geographic/geocentric conversion
// of EPSG Guidance Note 7-2 (operation method 9602, ecef.js), and 3D to 2D
// keeps latitude and longitude and drops the height (method 9659).

import { isNamedPoint } from "./core/arguments.js";
import { parseCoordinateNumber, parseMetres, validatePoint } from "./core/numbers.js";
import { ecefToGeodetic, geodeticToEcef } from "./ecef.js";
import { epsgNumberOf, getCrs } from "./projections/crs-catalog.js";
import { fromWgs84, toWgs84 } from "./projections/crs.js";
import { ConvertToolsError } from "../errors.js";

const AXIS_NAMES = ["latitude", "longitude", "height", "easting", "northing", "x", "y", "z"];
const THREE_DIMENSIONAL = ["geographic3D", "geocentric"];
// No real position lies this far below the ellipsoid (the deepest sea is 11 km).
// ECEF in kilometres does, and so does 0, 0, 0: with the height dropped they
// would look like places near a pole.
const LOWEST_HEIGHT = -100000; // metres

function invalid(message) {
  return new ConvertToolsError("INVALID_ARGUMENT", message);
}

function listed(axes) {
  return `${axes.slice(0, -1).join(", ")} and ${axes[axes.length - 1]}`;
}

/** Refuses a missing coordinate and one that belongs to another kind of CRS. */
function checkAxes(point, { code, kind, axes }) {
  const foreign = AXIS_NAMES.find((axis) => point[axis] !== undefined && !axes.includes(axis));
  if (foreign === "height" && kind === "geographic") {
    throw invalid("EPSG:4326 has no height. Use EPSG:4979 for latitude, longitude and height.");
  }
  if (foreign !== undefined) throw invalid(`${code} takes ${listed(axes)}, not ${foreign}.`);
  const missing = axes.find((axis) => point[axis] === undefined);
  if (missing === "height") {
    throw invalid("EPSG:4979 needs a height. Use EPSG:4326 for latitude and longitude alone.");
  }
  if (missing !== undefined) throw invalid(`${code} needs ${listed(axes)}: ${missing} is missing.`);
}

function parseAxis(value, axis) {
  const parse = axis === "latitude" || axis === "longitude" ? parseCoordinateNumber : parseMetres;
  return parse(value, axis);
}

/** A point of a CRS from its coordinates in the order of its axes. */
function pointOf({ code, axes }, values) {
  const point = { crs: code };
  axes.forEach((axis, index) => {
    point[axis] = values[index];
  });
  return point;
}

/**
 * WGS 84 position of a point, after the range checks of its CRS. The height is
 * there only when the CRS has one.
 */
function toGeodetic(crs, values) {
  if (crs.kind === "geocentric") return ecefToGeodetic(values[0], values[1], values[2]);
  if (crs.kind === "projected") {
    return toWgs84({ number: epsgNumberOf(crs.code) }, values[0], values[1]);
  }
  return { ...validatePoint(values[0], values[1]), height: values[2] };
}

function fromGeodetic(crs, { latitude, longitude, height }) {
  if (crs.kind === "geographic") return [latitude, longitude];
  if (crs.kind === "geographic3D") return [latitude, longitude, height];
  if (crs.kind === "projected") {
    return fromWgs84({ number: epsgNumberOf(crs.code) }, { latitude, longitude });
  }
  const { x, y, z } = geodeticToEcef(latitude, longitude, height);
  return [x, y, z];
}

/**
 * Transforms a position between two supported CRSs (see SUPPORTED_CRS_CODES).
 * The coordinates have names, so their order cannot be mistaken:
 * - EPSG:4326: `{ crs, latitude, longitude }`
 * - EPSG:4979: `{ crs, latitude, longitude, height }`, height above the
 *   ellipsoid
 * - EPSG:4978 (ECEF): `{ crs, x, y, z }`
 * - EPSG:3857, UTM (326xx, 327xx) and UPS (5041, 5042):
 *   `{ crs, easting, northing }`
 *
 * Exactly the coordinates of the CRS must be there: a height with EPSG:4326 is
 * refused, not dropped. Other properties are ignored. The result has the same
 * shape and can be passed in again.
 *
 * From three to two dimensions the height is dropped, as in EPSG's 3D to 2D
 * conversion; a point more than 100 km below the ellipsoid is refused then,
 * because it comes from ECEF in the wrong unit or from 0, 0, 0. From two to
 * three dimensions is refused, because the position
 * has no height; write it as EPSG:4979 with `height: 0` if that is what you
 * mean. Between two-dimensional CRSs the numbers are those of transformCrs;
 * with the same source and target they are the numbers given.
 * @param {import("../types.js").CrsPointInput} point
 * @param {string | number} targetCrs "EPSG:32636", "32636" or 32636
 * @returns {import("../types.js").CrsPoint} a new object; `crs` is written as
 *   "EPSG:32636"
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ARGUMENT,
 *   UNSUPPORTED_CRS, INVALID_NUMBER, LATITUDE_OUT_OF_RANGE,
 *   LONGITUDE_OUT_OF_RANGE, OUTSIDE_CRS_DOMAIN, OUTSIDE_UTM_DOMAIN,
 *   OUTSIDE_UPS_DOMAIN, GRID_COORDINATE_OUT_OF_RANGE
 * @example
 * transformPoint({ crs: "EPSG:4326", latitude: 39.933365, longitude: 32.859742 }, "EPSG:32636")
 * // { crs: "EPSG:32636", easting: 488015.9877822…, northing: 4420370.8436375… }
 */
export function transformPoint(point, targetCrs) {
  if (!isNamedPoint(point)) throw invalid("The point must be an object with crs and its coordinates.");
  if (point.crs === undefined) throw invalid('The point needs a crs, for example "EPSG:4326".');
  const source = getCrs(point.crs);
  checkAxes(point, source);
  const values = source.axes.map((axis) => parseAxis(point[axis], axis));

  const target = getCrs(targetCrs);
  if (THREE_DIMENSIONAL.includes(target.kind) && !THREE_DIMENSIONAL.includes(source.kind)) {
    throw invalid(
      `A position in ${source.code} has no height, which ${target.code} needs. Write it as EPSG:4979 with a height.`,
    );
  }
  const position = toGeodetic(source, values);
  if (position.height < LOWEST_HEIGHT && !THREE_DIMENSIONAL.includes(target.kind)) {
    throw new ConvertToolsError(
      "OUTSIDE_CRS_DOMAIN",
      `The point is more than 100 km below the ellipsoid, which ${target.code} cannot show. x, y and z are metres.`,
    );
  }
  const transformed = fromGeodetic(target, position);
  // With one CRS the checks have run; the way there and back would only move
  // the numbers by nanometres.
  return pointOf(target, source === target ? values : transformed);
}
