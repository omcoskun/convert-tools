// Transformation of positions with named coordinates between any two CRSs of
// the catalogue. No formula of its own: UTM, UPS and Web Mercator are those of
// transformCrs, EPSG:4979 <-> EPSG:4978 is the geographic/geocentric conversion
// of EPSG Guidance Note 7-2 (operation method 9602, ecef.js), and 3D to 2D
// keeps latitude and longitude and drops the height (method 9659).

import { isNamedPoint } from "./core/arguments.js";
import {
  CRS_AXES,
  LOWEST_HEIGHT,
  THREE_DIMENSIONAL,
  invalidArgument,
  parseAxis,
  pointOf,
  requireAxes,
  requireOwnZone,
} from "./core/named-axes.js";
import { validatePoint } from "./core/numbers.js";
import { ecefToGeodetic, geodeticToEcef } from "./ecef.js";
import { crsEntry } from "./projections/crs-catalog.js";
import { fromWgs84, toWgs84 } from "./projections/crs.js";
import { ConvertToolsError } from "../errors.js";

const HEIGHT_MESSAGES = {
  geographic: "EPSG:4326 has no height. Use EPSG:4979 for latitude, longitude and height.",
  geographic3D: "EPSG:4979 needs a height. Use EPSG:4326 for latitude and longitude alone.",
};

/**
 * WGS 84 position of a point, after the range checks of its CRS. The height is
 * there only when the CRS has one.
 */
function toGeodetic(entry, values) {
  const { crs } = entry;
  if (crs.kind === "geocentric") return ecefToGeodetic(values[0], values[1], values[2]);
  if (crs.kind === "projected") return toWgs84(entry, values[0], values[1]);
  return { ...validatePoint(values[0], values[1]), height: values[2] };
}

/** Point of a CRS at a WGS 84 position. */
function fromGeodetic(entry, { latitude, longitude, height }) {
  const { kind, code: crs } = entry.crs;
  if (kind === "geographic") return { crs, latitude, longitude };
  if (kind === "geographic3D") return { crs, latitude, longitude, height };
  if (kind === "projected") {
    const [easting, northing] = fromWgs84(entry, { latitude, longitude });
    return { crs, easting, northing };
  }
  const { x, y, z } = geodeticToEcef(latitude, longitude, height);
  return { crs, x, y, z };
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
 * refused, not dropped. `zone` and `north` of a result of utmUpsForward must be
 * those of a projected CRS; other properties are ignored. The result has the
 * same shape and can be passed in again.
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
  if (!isNamedPoint(point)) throw invalidArgument("The point must be an object with crs and its coordinates.");
  if (point.crs === undefined) throw invalidArgument('The point needs a crs, for example "EPSG:4326".');
  const sourceEntry = crsEntry(point.crs);
  const source = sourceEntry.crs;
  requireAxes(point, source.axes, CRS_AXES, source.code, HEIGHT_MESSAGES[source.kind]);
  const values = source.axes.map((axis) => parseAxis(point[axis], axis));
  requireOwnZone(point, sourceEntry);

  const targetEntry = crsEntry(targetCrs);
  const target = targetEntry.crs;
  if (THREE_DIMENSIONAL.includes(target.kind) && !THREE_DIMENSIONAL.includes(source.kind)) {
    throw invalidArgument(
      `A position in ${source.code} has no height, which ${target.code} needs. Write it as EPSG:4979 with a height.`,
    );
  }
  const position = toGeodetic(sourceEntry, values);
  if (position.height < LOWEST_HEIGHT && !THREE_DIMENSIONAL.includes(target.kind)) {
    throw new ConvertToolsError(
      "OUTSIDE_CRS_DOMAIN",
      `The point is more than 100 km below the ellipsoid, which ${target.code} cannot show. x, y and z are metres.`,
    );
  }
  const transformed = fromGeodetic(targetEntry, position);
  // With one CRS the checks have run; the way there and back would only move
  // the numbers by nanometres.
  return source === target ? pointOf(source, values) : transformed;
}
