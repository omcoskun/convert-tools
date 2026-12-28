import { tand } from "../core/angles.js";
import { DEGREE, RADIAN, WGS84 } from "../core/ellipsoid.js";
import { THREE_DIMENSIONAL } from "../core/named-axes.js";
import {
  compactNumber,
  parseCoordinateNumber,
  parseMetres,
  validatePoint,
} from "../core/numbers.js";
import {
  upsForward,
  upsInverse,
  utmForward,
  utmInverse,
} from "./utm-ups.js";
import { epsgDigitsOf, findCrs } from "./crs-catalog.js";
import { ConvertToolsError } from "../../errors.js";

const WEB_MERCATOR_MAX_LATITUDE = 85.0511287798066;
const WEB_MERCATOR_LIMIT = Math.PI * WGS84.a;
// The edge of the world is often written rounded, as 20037508.34278925, which
// is a few nanometres outside. The UTM and UPS grids have the same slack.
const WEB_MERCATOR_SLACK = 1e-6; // metres

/** Catalogue entry of a CRS whose positions are x and y alone. */
function entryOf(value) {
  const entry = findCrs(value);
  if (entry !== undefined && !THREE_DIMENSIONAL.includes(entry.crs.kind)) return entry;
  const digits = epsgDigitsOf(value);
  throw new ConvertToolsError(
    "UNSUPPORTED_CRS",
    digits === undefined
      ? "Use an EPSG code such as EPSG:4326."
      : `Projection definition is not available: EPSG:${digits}.`,
  );
}

function clampToWebMercator(value) {
  return Math.max(-WEB_MERCATOR_LIMIT, Math.min(WEB_MERCATOR_LIMIT, value));
}

/**
 * WGS 84 point of a position in a CRS of transformCrs, after its range checks.
 * @param {{ number: number }} definition EPSG code, already checked
 * @param {number} x easting, or longitude
 * @param {number} y northing, or latitude
 * @returns {{ latitude: number, longitude: number }}
 */
export function toWgs84(definition, x, y) {
  const { number } = definition;
  if (number === 4326) return validatePoint(y, x);
  if (number === 3857) {
    const limit = WEB_MERCATOR_LIMIT + WEB_MERCATOR_SLACK;
    if (Math.abs(x) > limit || Math.abs(y) > limit) {
      throw new ConvertToolsError("OUTSIDE_CRS_DOMAIN", "X or Y is outside the Web Mercator domain.");
    }
    const longitude = Math.max(
      -180,
      Math.min(180, (x / WGS84.a) * RADIAN),
    );
    const latitude =
      (2 * Math.atan(Math.exp(clampToWebMercator(y) / WGS84.a)) - Math.PI / 2) * RADIAN;
    return validatePoint(latitude, longitude);
  }
  if (number >= 32601 && number <= 32660) {
    return utmInverse(number - 32600, true, x, y);
  }
  if (number >= 32701 && number <= 32760) {
    return utmInverse(number - 32700, false, x, y);
  }
  return upsInverse(number === 5041, x, y);
}

/**
 * Position [x, y] of a WGS 84 point in a CRS of transformCrs.
 * @param {{ number: number }} definition EPSG code, already checked
 * @param {{ latitude: number, longitude: number }} point
 * @returns {number[]}
 */
export function fromWgs84(definition, point) {
  const result = projectFromWgs84(definition, point);
  if (!Number.isFinite(result[0]) || !Number.isFinite(result[1])) {
    throw new ConvertToolsError("OUTSIDE_CRS_DOMAIN", "The transformation did not produce finite coordinates.");
  }
  return result;
}

function projectFromWgs84(definition, point) {
  const { number } = definition;
  if (number === 4326) return [point.longitude, point.latitude];
  if (number === 3857) {
    if (Math.abs(point.latitude) > WEB_MERCATOR_MAX_LATITUDE) {
      throw new ConvertToolsError("OUTSIDE_CRS_DOMAIN", "Latitude is outside the Web Mercator domain.");
    }
    // asinh(tan φ) keeps full accuracy at the equator (exactly 0) and near
    // the edges, where log(tan(π/4 + φ/2)) loses up to 34 nm.
    return [
      WGS84.a * point.longitude * DEGREE,
      clampToWebMercator(WGS84.a * Math.asinh(tand(point.latitude))),
    ];
  }
  if (number >= 32601 && number <= 32660) {
    if (point.latitude < 0) {
      throw new ConvertToolsError("OUTSIDE_UTM_DOMAIN", "A northern UTM CRS cannot encode a southern point.");
    }
    const grid = utmForward(point.latitude, point.longitude, number - 32600, true);
    return [grid.easting, grid.northing];
  }
  if (number >= 32701 && number <= 32760) {
    if (point.latitude > 0) {
      throw new ConvertToolsError("OUTSIDE_UTM_DOMAIN", "A southern UTM CRS cannot encode a northern point.");
    }
    const grid = utmForward(point.latitude, point.longitude, number - 32700, false);
    return [grid.easting, grid.northing];
  }
  const north = number === 5041;
  const grid = upsForward(point.latitude, point.longitude, north);
  return [grid.easting, grid.northing];
}

/**
 * @param {string | number} value "EPSG:4326", "4326" or 4326
 * @returns {string} "EPSG:4326"
 * @throws {import("../../errors.js").ConvertToolsError} UNSUPPORTED_CRS
 */
export function normalizeEpsg(value) {
  return entryOf(value).crs.code;
}

/**
 * Transforms x/y between supported CRSs (see SUPPORTED_CRS). Geographic
 * input is x = longitude, y = latitude. transformPoint does the same with named
 * coordinates, and also takes EPSG:4978 and EPSG:4979, which x and y cannot
 * hold.
 * @param {string | number} sourceValue
 * @param {string | number} targetValue
 * @param {string | number} xValue
 * @param {string | number} yValue
 * @returns {import("../../types.js").CrsTransformResult}
 * @throws {import("../../errors.js").ConvertToolsError} UNSUPPORTED_CRS,
 *   INVALID_NUMBER, LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE, OUTSIDE_CRS_DOMAIN, OUTSIDE_UTM_DOMAIN,
 *   OUTSIDE_UPS_DOMAIN, GRID_COORDINATE_OUT_OF_RANGE
 */
export function transformCrs(sourceValue, targetValue, xValue, yValue) {
  const source = entryOf(sourceValue);
  const target = entryOf(targetValue);
  const parse = source.number === 4326 ? parseCoordinateNumber : parseMetres;
  const x = parse(xValue, "X");
  const y = parse(yValue, "Y");
  const [resultX, resultY] = fromWgs84(target, toWgs84(source, x, y));
  return {
    source: source.crs.code,
    target: target.crs.code,
    x: resultX,
    y: resultY,
    formattedX: compactNumber(resultX, 8),
    formattedY: compactNumber(resultY, 8),
  };
}

export const SUPPORTED_CRS = Object.freeze([
  "EPSG:4326",
  "EPSG:3857",
  "EPSG:32601–EPSG:32660",
  "EPSG:32701–EPSG:32760",
  "EPSG:5041",
  "EPSG:5042",
]);
