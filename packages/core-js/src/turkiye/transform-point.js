// Transformation of positions in Türkiye between TUREF, ED50 and WGS 84.
//
// The projections are transverse Mercator (EPSG operation method 9807,
// transverse-mercator.js) on GRS 80 and on International 1924. TUREF and WGS 84
// are connected by EPSG:5261, "TUREF to WGS 84 (1)": three translations of 0,
// accurate to 1 m. There is no formula for ED50: its published shifts are
// accurate to 2 m only, so this module does not choose one.

import { isNamedPoint } from "../geodesy/core/arguments.js";
import { fromGeocentric, toGeocentric } from "../geodesy/core/geocentric.js";
import {
  CRS_AXES,
  LOWEST_HEIGHT,
  THREE_DIMENSIONAL,
  invalidArgument,
  parseAxis,
  pointOf,
  requireAxes,
  requireOwnZone,
} from "../geodesy/core/named-axes.js";
import { validatePoint } from "../geodesy/core/numbers.js";
import { ED50, getTurkiyeCrs, turkiyeEntry } from "./crs-catalog.js";
import { ConvertToolsError } from "../errors.js";

const AREA = getTurkiyeCrs(5252).areaOfUse;
// A corner of the area comes back from a grid up to 1e-14 degrees outside it,
// and from a grid written with millimetres up to 0.5 mm.
const AREA_SLACK = 1e-8; // degrees
// The area reaches 1800 km from the farthest central meridian. Farther out the
// inverse series means nothing, and along the meridian it repeats.
const GRID_WIDTH = 2000000; // metres
const GRID_HEIGHT = 10000000; // metres

const OTHER_CODE = {
  "EPSG:4326": "EPSG:4979", "EPSG:4979": "EPSG:4326", "EPSG:5252": "EPSG:5251", "EPSG:5251": "EPSG:5252",
};

const isThreeDimensional = (crs) => THREE_DIMENSIONAL.includes(crs.kind);

function outside() {
  return new ConvertToolsError(
    "OUTSIDE_CRS_DOMAIN",
    "The point is outside Türkiye (34.2 to 43.45 N, 25.62 to 44.83 E). Check the order of the numbers and the zone.",
  );
}

function heightMessage({ code, kind }) {
  if (kind === "geographic3D") return `${code} needs a height. Use ${OTHER_CODE[code]} for latitude and longitude alone.`;
  if (kind !== "geographic") return undefined;
  const other = OTHER_CODE[code];
  return `${code} has no height.${other === undefined ? "" : ` Use ${other} for latitude, longitude and height.`}`;
}

function requireRelated(source, target) {
  if ((source.datum === ED50) !== (target.datum === ED50)) {
    throw new ConvertToolsError(
      "UNSUPPORTED_CRS",
      `No shift between ED50 and another datum is included (${source.crs.code} to ${target.crs.code}): it is accurate to 2 m only and has to be chosen on purpose.`,
    );
  }
  if (isThreeDimensional(target.crs) && !isThreeDimensional(source.crs)) {
    const { code } = source.crs;
    const start = code === "EPSG:4326" ? "EPSG:4979" : "EPSG:5251";
    throw invalidArgument(`A position in ${code} has no height, which ${target.crs.code} needs. Write it as ${start} with a height.`);
  }
}

/** Position on the ellipsoid of the source; the height only if it has one. */
function toGeodetic({ crs, datum, zone }, values, point) {
  if (crs.kind === "geocentric") return fromGeocentric(datum.ellipsoid, values[0], values[1], values[2]);
  if (crs.kind !== "projected") return { ...validatePoint(values[0], values[1]), height: values[2] };
  const x = point.easting - zone.falseEasting;
  const y = point.northing;
  requireZoneNumber({ crs, zone }, point.easting);
  if (!(Math.abs(x) <= GRID_WIDTH && y >= 0 && y <= GRID_HEIGHT)) throw outside();
  return zone.projection.inverse(zone.centralMeridian, x, y);
}

/**
 * An easting with a zone number belongs to that zone only: under the code of a
 * neighbouring zone, half of them would be a place in Türkiye about 740 km
 * away. A zone ends 500 km from its central meridian, where the next number
 * begins.
 */
function requireZoneNumber({ crs, zone }, easting) {
  const number = Math.floor(zone.falseEasting / 1000000);
  if (number === 0 || Math.floor(easting / 1000000) === number) return;
  throw new ConvertToolsError(
    "OUTSIDE_CRS_DOMAIN",
    `In ${crs.code} every easting starts with ${number}, the number of the zone. Use the code of the zone in which the point lies.`,
  );
}

function requireInside({ latitude, longitude }) {
  if (!(
    latitude >= AREA.south - AREA_SLACK && latitude <= AREA.north + AREA_SLACK &&
    longitude >= AREA.west - AREA_SLACK && longitude <= AREA.east + AREA_SLACK
  )) throw outside();
}

/** Coordinates in the target, by name. */
function fromGeodetic({ crs, datum, zone }, { latitude, longitude, height }) {
  if (crs.kind === "geocentric") return toGeocentric(datum.ellipsoid, latitude, longitude, height);
  if (crs.kind !== "projected") return { latitude, longitude, height };
  const { x, y } = zone.projection.forward(zone.centralMeridian, latitude, longitude);
  const easting = x + zone.falseEasting;
  requireZoneNumber({ crs, zone }, easting);
  return { easting, northing: y };
}

/**
 * Transforms a position in Türkiye between two CRSs of TURKIYE_CRS_CODES. The
 * coordinates have names, as in transformPoint, so EPSG's order (northing first
 * in the 3-degree zones) cannot be mistaken:
 * - geographic, EPSG:5252, 4230 and 4326: `{ crs, latitude, longitude }`
 * - EPSG:5251 and 4979: `{ crs, latitude, longitude, height }`
 * - geocentric, EPSG:5250 and 4978: `{ crs, x, y, z }`
 * - projected: `{ crs, northing, easting }`; in EPSG:5269 to 5275 and 2206 to
 *   2212 the easting starts with the number of the zone, and any other number
 *   is refused
 *
 * `zone` and `north`, as in a result of utmUpsForward, must be those of a
 * projected CRS, as in transformPoint. Only ED50 / UTM has them; beside the
 * coordinates of a TM or 3-degree zone they are refused.
 *
 * The result also says what was done. Within one datum `operation` is null and
 * `accuracyMetres` 0: a conversion adds no error to speak of. Between TUREF and
 * WGS 84 they are "EPSG:5261" and 1: the two are taken as equal, which is good
 * to 1 m. Latitude, longitude and height are copied, or x, y and z between
 * EPSG:5250 and 4978; the two ellipsoids differ by 0.1 mm. Both fields describe
 * this one call: in a chain of calls, keep the largest accuracyMetres yourself.
 *
 * ED50 cannot be combined with another datum. TUREF / UTM has no EPSG code and
 * is refused; EPSG:32635 to 32638 are WGS 84. From 3D to 2D the height is
 * dropped, from 2D to 3D is refused, as in transformPoint.
 *
 * Every position must lie in Türkiye, 34.2 to 43.45 N and 25.62 to 44.83 E,
 * where TUREF is meant to be used. That finds a swapped northing and easting,
 * but not a swapped latitude and longitude that are both between 34.2 and
 * 43.45. The position need not lie in the zone of the projection, so the easting
 * of another zone passes where it has no zone number (EPSG:5253 to 5259, 2319
 * to 2325), about 260 km away for the next zone.
 * @param {import("../types.js").TurkiyePointInput} point
 * @param {string | number} targetCrs "EPSG:5254", "5254" or 5254
 * @returns {import("../types.js").TurkiyePoint} a new object that can be passed
 *   in again
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ARGUMENT,
 *   UNSUPPORTED_CRS, INVALID_NUMBER, LATITUDE_OUT_OF_RANGE,
 *   LONGITUDE_OUT_OF_RANGE, OUTSIDE_CRS_DOMAIN
 * @example
 * transformTurkiyePoint({ crs: "EPSG:4326", latitude: 39.933365, longitude: 32.859742 }, "EPSG:5255")
 * // { crs: "EPSG:5255", northing: 4422139.6994035…, easting: 488011.1922590…,
 * //   operation: "EPSG:5261", accuracyMetres: 1 }
 */
export function transformTurkiyePoint(point, targetCrs) {
  if (!isNamedPoint(point)) throw invalidArgument("The point must be an object with crs and its coordinates.");
  if (point.crs === undefined) throw invalidArgument('The point needs a crs, for example "EPSG:5252".');
  const source = turkiyeEntry(point.crs);
  requireAxes(point, source.crs.axes, CRS_AXES, source.crs.code, heightMessage(source.crs));
  const values = source.crs.axes.map((axis) => parseAxis(point[axis], axis));
  requireOwnZone(point, source);
  const parsed = pointOf(source.crs, values);

  const target = turkiyeEntry(targetCrs);
  requireRelated(source, target);
  const position = toGeodetic(source, values, parsed);
  requireInside(position);
  if (position.height < LOWEST_HEIGHT && !isThreeDimensional(target.crs)) {
    throw new ConvertToolsError(
      "OUTSIDE_CRS_DOMAIN",
      `The point is more than 100 km below the ellipsoid, which ${target.crs.code} cannot show. x, y and z are metres.`,
    );
  }
  // The numbers stay with one CRS, and x, y, z between TUREF and WGS 84.
  const copied = source === target || (source.crs.kind === "geocentric" && target.crs.kind === "geocentric");
  const result = copied ? parsed : fromGeodetic(target, position);
  const oneDatum = source.datum === target.datum;
  return {
    ...pointOf(target.crs, target.crs.axes.map((axis) => result[axis])),
    operation: oneDatum ? null : "EPSG:5261",
    accuracyMetres: oneDatum ? 0 : 1,
  };
}
