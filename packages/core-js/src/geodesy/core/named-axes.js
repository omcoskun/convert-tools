// Internal module: checks of an object whose properties are named coordinates.

import { parseCoordinateNumber, parseMetres } from "./numbers.js";
import { ConvertToolsError } from "../../errors.js";

/** The coordinate names of all kinds of CRS. */
export const CRS_AXES = ["latitude", "longitude", "height", "easting", "northing", "x", "y", "z"];

/** The kinds of CRS whose positions have a height, written or contained. */
export const THREE_DIMENSIONAL = ["geographic3D", "geocentric"];

// No real position lies this far below the ellipsoid (the deepest sea is 11 km).
// ECEF in kilometres does, and so does 0, 0, 0: with the height dropped they
// would look like places near a pole.
export const LOWEST_HEIGHT = -100000; // metres

export function invalidArgument(message) {
  return new ConvertToolsError("INVALID_ARGUMENT", message);
}

function listed(axes) {
  return `${axes.slice(0, -1).join(", ")} and ${axes[axes.length - 1]}`;
}

/**
 * Refuses a missing coordinate and one that belongs elsewhere. A property whose
 * value is undefined counts as missing; other properties are ignored.
 * @param {object} point
 * @param {readonly string[]} axes
 * @param {readonly string[]} knownAxes names that are refused when they are not
 *   in `axes`
 * @param {string} subject start of the message, e.g. "EPSG:4326"
 * @param {string} [heightMessage] the whole message when the height is the one
 */
export function requireAxes(point, axes, knownAxes, subject, heightMessage) {
  const refuse = (axis, message) =>
    invalidArgument(axis === "height" && heightMessage !== undefined ? heightMessage : message);
  const foreign = knownAxes.find((axis) => point[axis] !== undefined && !axes.includes(axis));
  if (foreign !== undefined) throw refuse(foreign, `${subject} takes ${listed(axes)}, not ${foreign}.`);
  const missing = axes.find((axis) => point[axis] === undefined);
  if (missing !== undefined) throw refuse(missing, `${subject} needs ${listed(axes)}: ${missing} is missing.`);
}

/** Zone (0 = UPS) and hemisphere of a UTM or UPS code, or undefined. */
function utmUpsZone(number) {
  if (number === 5041 || number === 5042) return { zone: 0, north: number === 5041 };
  if (number > 32600 && number <= 32760) return { zone: number % 100, north: number < 32700 };
  if (number > 23000 && number <= 23060) return { zone: number % 100, north: true }; // ED50 / UTM
  return undefined;
}

function zoneText({ zone, north }) {
  const parts = [];
  if (typeof zone === "number") parts.push(`zone ${zone}`);
  if (typeof north === "boolean") parts.push(north ? "north" : "south");
  return parts.join(" ");
}

/**
 * Refuses a projected point with the `zone` or `north` of another grid, as in
 * { crs: "EPSG:32636", ...utmUpsForward(point) } for a point in zone 35: under
 * the code of the next zone the place would be 6 degrees away. Values of other
 * types are not those of utmUpsForward and are not looked at.
 * @param {{ zone?: unknown, north?: unknown }} point
 * @param {{ number: number, crs: { code: string, kind: string } }} entry
 */
export function requireOwnZone(point, { number, crs }) {
  if (crs.kind !== "projected") return;
  const { zone, north } = point;
  const hasZone = typeof zone === "number";
  const hasNorth = typeof north === "boolean";
  if (!hasZone && !hasNorth) return;
  const own = utmUpsZone(number);
  if (own === undefined) {
    throw invalidArgument(`The point says ${zoneText(point)}, as UTM and UPS coordinates do, and ${crs.code} is neither.`);
  }
  if ((hasZone && zone !== own.zone) || (hasNorth && north !== own.north)) {
    throw invalidArgument(`The point says ${zoneText(point)}, and ${crs.code} is ${zoneText(own)}. Use the code of its own zone.`);
  }
}

export function parseAxis(value, axis) {
  const parse = axis === "latitude" || axis === "longitude" ? parseCoordinateNumber : parseMetres;
  return parse(value, axis);
}

/** A point of a CRS from its coordinates in the order of its axes. */
export function pointOf({ code, axes }, values) {
  const point = { crs: code };
  for (let index = 0; index < axes.length; index += 1) point[axes[index]] = values[index];
  return point;
}
