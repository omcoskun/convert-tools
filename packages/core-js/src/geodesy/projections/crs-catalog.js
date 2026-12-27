// The CRSs this library knows, one entry per EPSG code. Names, axes, units,
// datum and areas of use are those of the EPSG Geodetic Parameter Dataset
// v13.102, taken from PROJ 9.9.0; contracts/crs-catalog.csv holds the same rows
// and the tests compare them.

import { ConvertToolsError } from "../../errors.js";
import { upperAscii } from "../../text.js";

const DATUM = "World Geodetic System 1984 ensemble";
const UTM_ZONES = 60;

/** A frozen catalogue entry; `area` is [west, south, east, north]. */
export function crsDefinition(number, name, kind, axes, unit, datum, area) {
  const [west, south, east, north] = area;
  return Object.freeze({
    code: `EPSG:${number}`,
    name,
    kind,
    axes: Object.freeze(axes),
    unit,
    datum,
    areaOfUse: Object.freeze({ west, south, east, north }),
  });
}

function definition(number, name, kind, axes, unit, ...area) {
  return crsDefinition(number, name, kind, axes, unit, DATUM, area);
}

function projected(number, name, west, south, east, north) {
  return definition(number, name, "projected", ["easting", "northing"], "metre", west, south, east, north);
}

function utm(zone, north) {
  const number = (north ? 32600 : 32700) + zone;
  // EPSG gives zone 29N, alone among the 120, an area with hundredths.
  const [west, top] = number === 32629 ? [-12.01, 84.01] : [6 * zone - 186, 84];
  return projected(
    number,
    `WGS 84 / UTM zone ${zone}${north ? "N" : "S"}`,
    west,
    north ? 0 : -80,
    6 * zone - 180,
    north ? top : 0,
  );
}

function definitions() {
  const list = [
    projected(3857, "WGS 84 / Pseudo-Mercator", -180, -85.06, 180, 85.06),
    definition(4326, "WGS 84", "geographic", ["latitude", "longitude"], "degree", -180, -90, 180, 90),
    definition(4978, "WGS 84", "geocentric", ["x", "y", "z"], "metre", -180, -90, 180, 90),
    definition(4979, "WGS 84", "geographic3D", ["latitude", "longitude", "height"], "degree, metre", -180, -90, 180, 90),
    projected(5041, "WGS 84 / UPS North (E,N)", -180, 60, 180, 90),
    projected(5042, "WGS 84 / UPS South (E,N)", -180, -90, 180, -60),
  ];
  for (const north of [true, false]) {
    for (let zone = 1; zone <= UTM_ZONES; zone += 1) list.push(utm(zone, north));
  }
  return new Map(list.map((crs) => [crs.code, crs]));
}

const DEFINITIONS = definitions();

/**
 * Digits of a code written as "EPSG:4326", "4326" or 4326, or undefined. Only
 * text and numbers are read, so no value can throw here.
 * @param {unknown} value
 * @returns {string | undefined}
 */
export function epsgDigitsOf(value) {
  const source = typeof value === "string" || typeof value === "number"
    ? upperAscii(String(value).trim())
    : "";
  const match = source.match(/^(?:EPSG:)?(\d+)$/);
  return match ? match[1] : undefined;
}

/** Number of a code, or NaN; see {@link epsgDigitsOf}. */
export function epsgNumberOf(value) {
  const digits = epsgDigitsOf(value);
  return digits === undefined ? NaN : Number(digits);
}

function find(value) {
  return DEFINITIONS.get(`EPSG:${epsgNumberOf(value)}`);
}

/**
 * Every CRS code of {@link getCrs} and transformPoint, one by one and ascending
 * by number: "EPSG:3857", "EPSG:4326", "EPSG:4978", "EPSG:4979", "EPSG:5041",
 * "EPSG:5042", then the 120 UTM zones. transformCrs takes all of them except
 * EPSG:4978 and EPSG:4979, whose positions have three coordinates.
 * @type {readonly import("../../types.js").CrsCode[]}
 */
export const SUPPORTED_CRS_CODES = Object.freeze([...DEFINITIONS.keys()]);

/**
 * Whether {@link getCrs} and transformPoint know a CRS. Never throws, whatever
 * it is given.
 * @param {unknown} value "EPSG:4326", "4326" or 4326
 * @returns {boolean}
 */
export function isSupportedCrs(value) {
  return find(value) !== undefined;
}

/**
 * What the EPSG dataset says about a CRS. `axes` are the property names of a
 * point for transformPoint, in the order EPSG gives the axes: latitude comes
 * before longitude in EPSG:4326, whereas transformCrs takes x = longitude.
 * `areaOfUse` is where EPSG recommends the CRS, in degrees; the functions of
 * this library have their own, mostly wider limits.
 * @param {string | number} value "EPSG:4326", "4326" or 4326
 * @returns {import("../../types.js").CrsDefinition} frozen; the same object for
 *   the same code
 * @throws {import("../../errors.js").ConvertToolsError} UNSUPPORTED_CRS
 */
export function getCrs(value) {
  const crs = find(value);
  if (crs === undefined) {
    const digits = epsgDigitsOf(value);
    throw new ConvertToolsError(
      "UNSUPPORTED_CRS",
      digits === undefined ? "Use an EPSG code such as EPSG:4326." : `EPSG:${digits} is not a CRS of this library.`,
    );
  }
  return crs;
}
