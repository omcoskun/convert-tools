// The CRSs of Türkiye: TUREF, ED50 and their transverse Mercator projections.
// Names, axes, units, areas of use and parameters are those of the EPSG
// Geodetic Parameter Dataset v13.102, taken from PROJ 9.9.0;
// contracts/turkiye-crs.csv holds the same rows and the tests compare them.
// WGS 84 is here as the partner of TUREF, with the entries of getCrs.

import { WGS84, WGS84_DERIVED, ellipsoidConstants } from "../geodesy/core/ellipsoid.js";
import {
  crsDefinition,
  crsEntry,
  entryIndex,
  epsgDigitsOf,
  epsgNumberOf,
  findEntry,
} from "../geodesy/projections/crs-catalog.js";
import { transverseMercator } from "../geodesy/projections/transverse-mercator.js";
import { ConvertToolsError } from "../errors.js";

const WGS84_DATUM = { name: crsEntry(4326).crs.datum, ellipsoid: WGS84_DERIVED };
const TUREF = {
  name: "Turkish National Reference Frame",
  ellipsoid: ellipsoidConstants(6378137, 1 / 298.257222101), // GRS 80
};
export const ED50 = {
  name: "European Datum 1950",
  ellipsoid: ellipsoidConstants(6378388, 1 / 297), // International 1924
};

/** Area of use of TUREF, on land and at sea: [west, south, east, north]. */
const TURKIYE = [25.62, 34.2, 44.83, 43.45];
// Areas of use of the 3-degree zones, central meridians 27, 30 … 45.
const ZONES = [
  [25.62, 36.5, 28.5, 42.11],
  [28.5, 36.07, 31.5, 41.46],
  [31.5, 35.97, 34.5, 42.07],
  [34.5, 35.81, 37.5, 42.15],
  [37.5, 36.66, 40.5, 41.19],
  [40.5, 37.02, 43.5, 41.6],
  [43.5, 36.97, 44.83, 41.02],
];
// EPSG gives ED50 / UTM for all of Europe.
const UTM_ZONES = [
  [35, [24, 25.71, 30, 84.73]],
  [36, [30, 29.19, 36, 84.7]],
  [37, [36, 29.18, 42, 79.07]],
  [38, [42, 36.97, 44.83, 41.6]],
];

/**
 * @typedef {object} Entry
 * @property {number} number EPSG code
 * @property {import("../types.js").CrsDefinition<import("../types.js").TurkiyeCrsCode>} crs
 * @property {{ name: string, ellipsoid: object }} datum
 * @property {{ projection: object, centralMeridian: number, falseEasting: number }} [zone]
 *   of a projected CRS; the false northing is 0 in all of them
 */

/** @returns {Entry[]} ascending by number */
function catalogue() {
  const list = [];
  const add = (datum, zone, number, name, kind, axes, unit, area) =>
    list.push({ number, crs: crsDefinition(number, name, kind, axes, unit, datum.name, area), datum, zone });

  for (const code of [4326, 4978, 4979]) list.push({ ...crsEntry(code), datum: WGS84_DATUM });
  add(TUREF, undefined, 5250, "TUREF", "geocentric", ["x", "y", "z"], "metre", TURKIYE);
  add(TUREF, undefined, 5251, "TUREF", "geographic3D", ["latitude", "longitude", "height"], "degree, metre", TURKIYE);
  add(TUREF, undefined, 5252, "TUREF", "geographic", ["latitude", "longitude"], "degree", TURKIYE);
  add(ED50, undefined, 4230, "ED50", "geographic", ["latitude", "longitude"], "degree", [-16.1, 25.71, 48.61, 84.73]);

  for (const [datum, name, firstTm, firstZone] of [[TUREF, "TUREF", 5253, 5269], [ED50, "ED50", 2319, 2206]]) {
    const projection = transverseMercator(datum.ellipsoid, 1);
    ZONES.forEach((area, index) => {
      const centralMeridian = 27 + 3 * index;
      const zone = 9 + index;
      // The number of the zone leads the easting: 11 500 000 in zone 11.
      for (const [number, title, falseEasting] of [
        [firstTm + index, `TM${centralMeridian}`, 500000],
        [firstZone + index, `3-degree Gauss-Kruger zone ${zone}`, zone * 1000000 + 500000],
      ]) {
        add(datum, { projection, centralMeridian, falseEasting }, number, `${name} / ${title}`,
          "projected", ["northing", "easting"], "metre", area);
      }
    });
  }
  const utm = transverseMercator(ED50.ellipsoid, WGS84.utmScale);
  for (const [zone, area] of UTM_ZONES) {
    add(ED50, { projection: utm, centralMeridian: 6 * zone - 183, falseEasting: 500000 }, 23000 + zone,
      `ED50 / UTM zone ${zone}N`, "projected", ["easting", "northing"], "metre", area);
  }
  return list.sort((first, second) => first.number - second.number);
}

const CATALOGUE = catalogue();
const INDEX = entryIndex(CATALOGUE);

/**
 * Every CRS code of {@link getTurkiyeCrs} and transformTurkiyePoint, ascending
 * by number: 14 of TUREF / TM and 3-degree Gauss-Kruger zones, the same 14 of
 * ED50, ED50 / UTM zones 35 to 38, EPSG:4230, 5250, 5251, 5252, and WGS 84
 * (EPSG:4326, 4978, 4979).
 * @type {readonly import("../types.js").TurkiyeCrsCode[]}
 */
export const TURKIYE_CRS_CODES = Object.freeze(CATALOGUE.map((entry) => entry.crs.code));

/**
 * Entry of a code, with its datum and projection.
 * @param {unknown} value "EPSG:5254", "5254" or 5254
 * @returns {Entry}
 */
export function turkiyeEntry(value) {
  const entry = findEntry(INDEX, value);
  if (entry !== undefined) return entry;
  const number = epsgNumberOf(value);
  let message = `EPSG:${epsgDigitsOf(value)} is not a CRS of the Türkiye module.`;
  if (Number.isNaN(number)) {
    message = "Use an EPSG code such as EPSG:5254.";
  } else if ((number > 32600 && number <= 32660) || (number > 32700 && number <= 32760)) {
    message = `EPSG:${number} is UTM on WGS 84, and TUREF / UTM has no EPSG code. Go through EPSG:4326 and transformPoint if WGS 84 is meant.`;
  }
  throw new ConvertToolsError("UNSUPPORTED_CRS", message);
}

/**
 * What the EPSG dataset says about a CRS of this module; see getCrs. `axes`
 * shows EPSG's order, which is northing before easting in the 3-degree zones; a
 * point is read by the names, so the order of its properties does not matter.
 * @param {string | number} value "EPSG:5254", "5254" or 5254
 * @returns {import("../types.js").CrsDefinition<import("../types.js").TurkiyeCrsCode>}
 *   frozen; the same object for the same code
 * @throws {import("../errors.js").ConvertToolsError} UNSUPPORTED_CRS
 */
export function getTurkiyeCrs(value) {
  return turkiyeEntry(value).crs;
}
