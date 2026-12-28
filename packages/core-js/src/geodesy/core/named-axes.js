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
