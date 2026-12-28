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

/**
 * @typedef {object} CrsEntry
 * @property {number} number EPSG code
 * @property {import("../../types.js").CrsDefinition} crs
 */

function entry(number, name, kind, axes, unit, ...area) {
  return { number, crs: crsDefinition(number, name, kind, axes, unit, DATUM, area) };
}

function projected(number, name, west, south, east, north) {
  return entry(number, name, "projected", ["easting", "northing"], "metre", west, south, east, north);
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

/** @returns {CrsEntry[]} ascending by number */
function catalogue() {
  const list = [
    projected(3857, "WGS 84 / Pseudo-Mercator", -180, -85.06, 180, 85.06),
    entry(4326, "WGS 84", "geographic", ["latitude", "longitude"], "degree", -180, -90, 180, 90),
    entry(4978, "WGS 84", "geocentric", ["x", "y", "z"], "metre", -180, -90, 180, 90),
    entry(4979, "WGS 84", "geographic3D", ["latitude", "longitude", "height"], "degree, metre", -180, -90, 180, 90),
    projected(5041, "WGS 84 / UPS North (E,N)", -180, 60, 180, 90),
    projected(5042, "WGS 84 / UPS South (E,N)", -180, -90, 180, -60),
  ];
  for (const north of [true, false]) {
    for (let zone = 1; zone <= UTM_ZONES; zone += 1) list.push(utm(zone, north));
  }
  return list;
}

const CATALOGUE = catalogue();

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

/**
 * The entries of a catalogue under their number and under their code, for
 * {@link findEntry}.
 * @template {CrsEntry} Entry
 * @param {readonly Entry[]} entries
 * @returns {Map<unknown, Entry>}
 */
export function entryIndex(entries) {
  const index = new Map();
  for (const item of entries) index.set(item.number, item).set(item.crs.code, item);
  return index;
}

/**
 * The entry of a code in any accepted spelling, or undefined. 4326 and
 * "EPSG:4326" are found as they are, because reading the text takes a good part
 * of the time of a transformation.
 * @template {CrsEntry} Entry
 * @param {Map<unknown, Entry>} index from {@link entryIndex}
 * @param {unknown} value
 * @returns {Entry | undefined}
 */
export function findEntry(index, value) {
  const found = index.get(value);
  return found !== undefined ? found : index.get(epsgNumberOf(value));
}

const INDEX = entryIndex(CATALOGUE);

/**
 * Entry of a CRS of this library, or undefined.
 * @param {unknown} value
 * @returns {CrsEntry | undefined}
 */
export function findCrs(value) {
  return findEntry(INDEX, value);
}

/**
 * Every CRS code of {@link getCrs} and transformPoint, one by one and ascending
 * by number: "EPSG:3857", "EPSG:4326", "EPSG:4978", "EPSG:4979", "EPSG:5041",
 * "EPSG:5042", then the 120 UTM zones. transformCrs takes all of them except
 * EPSG:4978 and EPSG:4979, whose positions have three coordinates.
 * @type {readonly import("../../types.js").CrsCode[]}
 */
export const SUPPORTED_CRS_CODES = Object.freeze(CATALOGUE.map(({ crs }) => crs.code));

/**
 * Whether {@link getCrs} and transformPoint know a CRS. Never throws, whatever
 * it is given.
 * @param {unknown} value "EPSG:4326", "4326" or 4326
 * @returns {boolean}
 */
export function isSupportedCrs(value) {
  return findCrs(value) !== undefined;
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
  return crsEntry(value).crs;
}

/**
 * {@link getCrs} with the number of the code.
 * @param {unknown} value
 * @returns {CrsEntry}
 */
export function crsEntry(value) {
  const found = findCrs(value);
  if (found === undefined) {
    const digits = epsgDigitsOf(value);
    throw new ConvertToolsError(
      "UNSUPPORTED_CRS",
      digits === undefined ? "Use an EPSG code such as EPSG:4326." : `EPSG:${digits} is not a CRS of this library.`,
    );
  }
  return found;
}
