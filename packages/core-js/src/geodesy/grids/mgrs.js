// Military Grid Reference System (NGA.SIG.0012).
//
// Lettering, truncation and the band/row consistency rules follow
// GeographicLib's MGRS class (Karney), the reference used for the contract
// vectors: grid coordinates are first floored to whole micrometres and the
// digits are then truncated, the zone is always written with two digits, and
// a 100 km square is accepted only if it can lie in the stated latitude band.

import { latitudeBandIndex, utmUpsForward, utmUpsInverse } from "../projections/utm-ups.js";
import { gridMetres, isNamedPoint, namedPointValues, requireNamedPoint } from "../core/arguments.js";
import { ConvertToolsError } from "../../errors.js";
import { compactCode, hasSplitDigits, upperAscii } from "../../text.js";

const TILE = 100000;
const MICROMETRES_PER_METRE = 1e6;
const TILE_MICROMETRES = TILE * MICROMETRES_PER_METRE; // 1e11
const MAX_DIGITS = 11; // GeographicLib's internal resolution: 1 µm
const ANGLE_EPSILON = 2 ** -46; // degrees; GeographicLib MGRS angeps
// GeographicLib MGRS::CheckCoords: a coordinate on the excluded upper end
// (max easting, or max south northing) is shifted down by 2^-(53-25) m.
const BOUNDARY_EPSILON = 2 ** -28;

// A grid point taken through latitude and longitude comes back within a few
// nanometres; 1 µm is the resolution GeographicLib's MGRS works at.
const SOURCE_GRID_TOLERANCE_METRES = 1e-6;
const UTM_FALSE_NORTHING = 10000000;

const LATITUDE_BANDS = "CDEFGHJKLMNPQRSTUVWX";
const UTM_COLUMNS = ["ABCDEFGH", "JKLMNPQR", "STUVWXYZ"];
const UTM_ROWS = "ABCDEFGHJKLMNPQRSTUV";
const UPS_BANDS = "ABYZ";
const UPS_COLUMNS = ["JKLPQRSTUXYZ", "ABCFGHJKLPQR", "RSTUXYZ", "ABCFGHJ"];
const UPS_ROWS = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "ABCDEFGHJKLMNP"];

const MIN_UTM_COLUMN = 1;
const MAX_UTM_SOUTH_ROW = 100;
const UTM_ROW_PERIOD = 20;
const UTM_EVEN_ROW_SHIFT = 5;
const MIN_UPS_SOUTH_INDEX = 8;
const MIN_UPS_NORTH_INDEX = 13;
const UPS_EASTING_INDEX = 20;
// GeographicLib MGRS::CheckCoords limits in 100 km tiles, indexed by
// (utmp ? 2 : 0) + (northp ? 1 : 0): UPS S, UPS N, UTM S, UTM N.
const MGRS_MIN_EASTING = [8, 13, 1, 1];
const MGRS_MAX_EASTING = [32, 27, 9, 9];
const MGRS_MIN_NORTHING = [8, 13, 10, -90];
const MGRS_MAX_NORTHING = [32, 27, 195, 95];

/**
 * Port of GeographicLib MGRS::CheckCoords. A coordinate on the excluded
 * upper end of its own grid (UTM N/S, UPS N/S) is shifted down by 2^-28 m;
 * the UTM equator keeps the S hemisphere with the same shift. Any other
 * out-of-range coordinate is refused. Returns the possibly corrected
 * hemisphere and coordinates.
 */
function checkCoords(grid) {
  const utm = grid.zone !== 0;
  let north = grid.north;
  let easting = grid.easting;
  let northing = grid.northing;
  const ind = (utm ? 2 : 0) + (north ? 1 : 0);
  const ix = Math.floor(easting / TILE);
  const iy = Math.floor(northing / TILE);
  if (!(ix >= MGRS_MIN_EASTING[ind] && ix < MGRS_MAX_EASTING[ind])) {
    if (ix === MGRS_MAX_EASTING[ind] && easting === MGRS_MAX_EASTING[ind] * TILE) {
      easting -= BOUNDARY_EPSILON;
    } else {
      throw new ConvertToolsError("OUTSIDE_MGRS_DOMAIN", "Easting is outside the MGRS range for its hemisphere.");
    }
  }
  if (!(iy >= MGRS_MIN_NORTHING[ind] && iy < MGRS_MAX_NORTHING[ind])) {
    if (iy === MGRS_MAX_NORTHING[ind] && northing === MGRS_MAX_NORTHING[ind] * TILE) {
      northing -= BOUNDARY_EPSILON;
    } else {
      throw new ConvertToolsError("OUTSIDE_MGRS_DOMAIN", "Northing is outside the MGRS range for its hemisphere.");
    }
  }
  if (utm) {
    if (north && iy < 0) {
      north = false;
      northing += 10000000;
    } else if (!north && iy >= MAX_UTM_SOUTH_ROW) {
      if (northing === MAX_UTM_SOUTH_ROW * TILE) {
        northing -= BOUNDARY_EPSILON;
      } else {
        north = true;
        northing -= 10000000;
      }
    }
  }
  return { north, easting, northing };
}

/**
 * True row index in [-90, 95) for a band (-10…9), column (0…7) and periodic
 * row (0…19), or MAX_UTM_SOUTH_ROW when the square cannot lie in the band.
 * Port of GeographicLib MGRS::UTMRow.
 */
function utmRow(band, column, periodicRow) {
  const centre = (100 * (8 * band + 4)) / 90;
  const north = band >= 0 ? 1 : 0;
  const minimumRow = band > -10 ? Math.floor(centre - 4.3 - 0.1 * north) : -90;
  const maximumRow = band < 9 ? Math.floor(centre + 4.4 - 0.1 * north) : 94;
  const baseRow = Math.trunc((minimumRow + maximumRow) / 2) - UTM_ROW_PERIOD / 2;
  let row =
    ((periodicRow - baseRow + MAX_UTM_SOUTH_ROW) % UTM_ROW_PERIOD) + baseRow;
  if (!(row >= minimumRow && row <= maximumRow)) {
    // Northings 71e5 and 80e5 cross band boundaries inside particular
    // columns; these rows are valid only there.
    const foldedBand = band >= 0 ? band : -band - 1;
    const foldedRow = row >= 0 ? row : -row - 1;
    const foldedColumn = column < 4 ? column : -column + 7;
    if (
      !(
        (foldedRow === 70 && foldedBand === 8 && foldedColumn >= 2) ||
        (foldedRow === 71 && foldedBand === 7 && foldedColumn <= 2) ||
        (foldedRow === 79 && foldedBand === 9 && foldedColumn >= 1) ||
        (foldedRow === 80 && foldedBand === 8 && foldedColumn <= 1)
      )
    ) {
      row = MAX_UTM_SOUTH_ROW;
    }
  }
  return row;
}

function validatePrecision(precision) {
  if (!Number.isInteger(precision) || precision < 0 || precision > 5) {
    throw new ConvertToolsError("INVALID_PRECISION", "MGRS precision must be between 0 and 5.");
  }
}

function digitText(micrometres, tileIndex, precision) {
  if (precision === 0) return "";
  const withinTile = micrometres - tileIndex * TILE_MICROMETRES;
  const value = Math.floor(withinTile / 10 ** (MAX_DIGITS - precision));
  return String(value).padStart(precision, "0");
}

// Northing counted from the equator, so that the equator is the same line as
// 0 m north and as 10 000 000 m south.
function signedNorthing(grid) {
  return grid.zone !== 0 && !grid.north ? grid.northing - UTM_FALSE_NORTHING : grid.northing;
}

function isGrid({ zone, north, easting, northing }) {
  return Number.isInteger(zone) && typeof north === "boolean" && Number.isFinite(easting) && Number.isFinite(northing);
}

/**
 * The UTM/UPS coordinates of a point. Those it was entered with, in
 * `sourceGrid` or beside the point as in a result of decodeMgrs, are used as
 * they are, so whole metres stay whole instead of coming back a few
 * nanometres short and losing an MGRS digit:
 * - those of an MGRS square keep the zone of the code, even where the point
 *   lies in the neighbouring zone (as GeoConvert does);
 * - other UTM/UPS coordinates are kept when they are the point's coordinates
 *   in its standard zone.
 * A point whose latitude or longitude was changed afterwards is projected.
 */
export function gridOf(point, latitude, longitude) {
  const beside = point.sourceGrid == null;
  const entered = beside ? point : point.sourceGrid;
  if (!isGrid(entered)) {
    if (beside) return utmUpsForward(latitude, longitude);
    // Numbers that became text on the way would lose the last MGRS digit.
    throw new ConvertToolsError("INVALID_ARGUMENT", "sourceGrid must have a whole zone, a boolean north and numeric metres.");
  }
  if (beside ? point.cellMetres !== undefined : point.sourceKind === "cell") {
    const own = utmUpsInverse(
      entered.zone,
      entered.north,
      entered.easting,
      entered.northing,
      { latitudeLimit: false },
    );
    if (own.latitude === latitude && own.longitude === longitude) return entered;
  }
  const projected = utmUpsForward(latitude, longitude);
  return entered.zone === projected.zone &&
    (entered.zone !== 0 || entered.north === projected.north) &&
    Math.abs(entered.easting - projected.easting) <= SOURCE_GRID_TOLERANCE_METRES &&
    Math.abs(signedNorthing(entered) - signedNorthing(projected)) <= SOURCE_GRID_TOLERANCE_METRES
    ? entered
    : projected;
}

/**
 * Encodes a WGS 84 point as MGRS. Digits are truncated, never rounded, so the
 * code names the square that contains the point.
 *
 * Call it with one object, encodeMgrs({ latitude, longitude }, precision): its
 * order cannot be mistaken. A point from fromUtmUps, fromUtmBand, fromMgrs or
 * decodeMgrs keeps the digits and the zone it was entered with under the same
 * conditions as in coordinateResults, so both write the same code. Its latitude
 * and longitude alone can come back a few nanometres short and give the
 * neighbouring square.
 * @param {number | import("../../types.js").CoordinateInput} latitude degrees,
 *   or the point
 * @param {number} [longitude] degrees; after a point, the precision
 * @param {number} [precision=5] digits per axis: 0 (100 km) … 5 (1 m)
 * @returns {string} e.g. "38SLC3918701405"; the zone always has two digits
 * @throws {import("../../errors.js").ConvertToolsError} INVALID_PRECISION,
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE; for a point also
 *   INVALID_ARGUMENT, INVALID_NUMBER (text), UNSUPPORTED_CRS (a `crs` other than
 *   WGS 84), INVALID_ZONE and GRID_COORDINATE_OUT_OF_RANGE (grid coordinates
 *   of an MGRS square that were changed)
 */
export function encodeMgrs(latitude, longitude, precision = 5) {
  if (isNamedPoint(latitude)) {
    requireNamedPoint(latitude, arguments, 2);
    const digits = longitude === undefined ? 5 : longitude;
    validatePrecision(digits);
    const point = namedPointValues(latitude);
    return encodeGridAsMgrs(gridOf(latitude, point.latitude, point.longitude), point.latitude, digits);
  }
  validatePrecision(precision);
  return encodeGridAsMgrs(utmUpsForward(latitude, longitude), latitude, precision);
}

/**
 * Encodes UTM or UPS coordinates as MGRS without a detour through latitude
 * and longitude, so the digits are those of the easting and northing given:
 * 491359 m is written 91359, where the detour can come back a few nanometres
 * short and truncate to 91358. The zone is kept as given, and MGRS's own
 * limits apply instead of the 80°S…84°N limit of the UTM inverse (as in
 * GeographicLib's MGRS::Forward with grid coordinates).
 * @param {number} zone 0 for UPS, otherwise 1–60
 * @param {boolean} north hemisphere of the false northing
 * @param {number | string} easting metres
 * @param {number | string} northing metres
 * @param {number} [precision=5] digits per axis: 0 (100 km) … 5 (1 m)
 * @returns {string} e.g. "35SMV9135990835"
 * @throws {import("../../errors.js").ConvertToolsError} INVALID_PRECISION,
 *   INVALID_ZONE, INVALID_HEMISPHERE, INVALID_NUMBER,
 *   GRID_COORDINATE_OUT_OF_RANGE, OUTSIDE_MGRS_DOMAIN
 */
export function encodeMgrsFromUtmUps(zone, north, easting, northing, precision = 5) {
  validatePrecision(precision);
  const grid = {
    zone,
    north,
    easting: gridMetres(easting, "Easting"),
    northing: gridMetres(northing, "Northing"),
  };
  const { latitude } = utmUpsInverse(zone, north, grid.easting, grid.northing, { latitudeLimit: false });
  return encodeGridAsMgrs(grid, latitude, precision);
}

/**
 * Port of GeographicLib MGRS::Forward(zone, northp, x, y, lat, prec): the
 * letters and digits of grid coordinates whose latitude is already known. The
 * latitude only selects the band letter.
 * @param {{zone: number, north: boolean, easting: number, northing: number}} grid
 * @param {number} latitude degrees
 * @param {number} precision 0 … 5, already validated
 * @returns {string}
 */
export function encodeGridAsMgrs(grid, latitude, precision) {
  const { north, easting, northing } = checkCoords(grid);
  const x = Math.floor(easting * MICROMETRES_PER_METRE);
  const y = Math.floor(northing * MICROMETRES_PER_METRE);
  const column = Math.floor(x / TILE_MICROMETRES);
  const row = Math.floor(y / TILE_MICROMETRES);
  let letters;
  if (grid.zone !== 0) {
    const band =
      Math.abs(latitude) < ANGLE_EPSILON
        ? north
          ? 0
          : -1
        : latitudeBandIndex(latitude);
    const columnIndex = column - MIN_UTM_COLUMN;
    const trueRow = utmRow(band, columnIndex, row % UTM_ROW_PERIOD);
    if (trueRow !== row - (north ? 0 : MAX_UTM_SOUTH_ROW)) {
      throw new ConvertToolsError("OUTSIDE_MGRS_DOMAIN", "Latitude is inconsistent with the UTM coordinates.");
    }
    const zoneIndex = grid.zone - 1;
    letters =
      String(grid.zone).padStart(2, "0") +
      LATITUDE_BANDS[band + 10] +
      UTM_COLUMNS[zoneIndex % 3][columnIndex] +
      UTM_ROWS[(row + (zoneIndex & 1 ? UTM_EVEN_ROW_SHIFT : 0)) % UTM_ROW_PERIOD];
  } else {
    const east = column >= UPS_EASTING_INDEX;
    const bandIndex = (north ? 2 : 0) + (east ? 1 : 0);
    const columnOffset = east
      ? UPS_EASTING_INDEX
      : north
        ? MIN_UPS_NORTH_INDEX
        : MIN_UPS_SOUTH_INDEX;
    const rowOffset = north ? MIN_UPS_NORTH_INDEX : MIN_UPS_SOUTH_INDEX;
    const columnLetter = UPS_COLUMNS[bandIndex][column - columnOffset];
    const rowLetter = UPS_ROWS[north ? 1 : 0][row - rowOffset];
    if (!columnLetter || !rowLetter) {
      throw new ConvertToolsError("OUTSIDE_MGRS_DOMAIN", "UPS coordinate is outside the MGRS lettering grid.");
    }
    letters = UPS_BANDS[bandIndex] + columnLetter + rowLetter;
  }
  return letters + digitText(x, column, precision) + digitText(y, row, precision);
}

function lookup(alphabet, character) {
  return character === undefined ? -1 : alphabet.indexOf(character);
}

/**
 * Decodes MGRS to its grid square. With `center` (default) the returned point
 * is the centre of the square, otherwise its south-west corner.
 * Throws when the square cannot lie in the stated zone and latitude band.
 * @param {string} value e.g. "38SLC3918701405" or "38S LC 39187 01405"
 * @param {boolean} [center=true] any other type is refused, so that
 *   codes.map(decodeMgrs) fails instead of taking the index for `center`
 * @returns {import("../../types.js").MgrsCell}
 * @throws {import("../../errors.js").ConvertToolsError} INVALID_MGRS,
 *   MGRS_SQUARE_NOT_IN_BAND, INVALID_ARGUMENT (center),
 *   GRID_COORDINATE_OUT_OF_RANGE
 */
export function decodeMgrs(value, center = true) {
  if (typeof center !== "boolean") {
    throw new ConvertToolsError("INVALID_ARGUMENT", "center must be true or false.");
  }
  const source = compactCode(value);
  if (source === null) throw new ConvertToolsError("INVALID_MGRS", "MGRS must be a text.");
  if (hasSplitDigits(value)) {
    throw new ConvertToolsError("INVALID_MGRS", "MGRS zone, easting and northing must not be split; easting and northing need the same number of digits.");
  }
  let position = 0;
  let zone = 0;
  while (position < source.length && /\d/.test(source[position])) {
    zone = zone * 10 + Number(source[position]);
    position += 1;
  }
  if (position > 2) throw new ConvertToolsError("INVALID_MGRS", "MGRS zone has more than two digits.");
  if (position > 0 && !(zone >= 1 && zone <= 60)) {
    throw new ConvertToolsError("INVALID_MGRS", "MGRS zone must be from 1 to 60.");
  }
  const utm = position > 0;
  let band = lookup(utm ? LATITUDE_BANDS : UPS_BANDS, source[position]);
  if (band < 0) throw new ConvertToolsError("INVALID_MGRS", "Invalid MGRS latitude band letter.");
  position += 1;
  const north = band >= (utm ? 10 : 2);
  if (source.length - position < 2) {
    throw new ConvertToolsError("INVALID_MGRS", "MGRS must include the 100 km square letters.");
  }
  let column = lookup(
    utm ? UTM_COLUMNS[(zone - 1) % 3] : UPS_COLUMNS[band],
    source[position],
  );
  if (column < 0) throw new ConvertToolsError("INVALID_MGRS", "Invalid MGRS 100 km column letter.");
  let row = lookup(utm ? UTM_ROWS : UPS_ROWS[north ? 1 : 0], source[position + 1]);
  if (row < 0) throw new ConvertToolsError("INVALID_MGRS", "Invalid MGRS 100 km row letter.");
  position += 2;

  if (utm) {
    if ((zone - 1) & 1) {
      row = (row + UTM_ROW_PERIOD - UTM_EVEN_ROW_SHIFT) % UTM_ROW_PERIOD;
    }
    band -= 10;
    row = utmRow(band, column, row);
    if (row === MAX_UTM_SOUTH_ROW) {
      throw new ConvertToolsError("MGRS_SQUARE_NOT_IN_BAND", "MGRS 100 km square is not in its zone and latitude band.");
    }
    row = north ? row : row + MAX_UTM_SOUTH_ROW;
    column += MIN_UTM_COLUMN;
  } else {
    const east = (band & 1) === 1;
    column += east
      ? UPS_EASTING_INDEX
      : north
        ? MIN_UPS_NORTH_INDEX
        : MIN_UPS_SOUTH_INDEX;
    row += north ? MIN_UPS_NORTH_INDEX : MIN_UPS_SOUTH_INDEX;
  }

  const digits = source.slice(position);
  if (!/^\d*$/.test(digits)) throw new ConvertToolsError("INVALID_MGRS", "MGRS digits contain a non-digit.");
  if (digits.length % 2 !== 0) {
    throw new ConvertToolsError("INVALID_MGRS", "MGRS must end with an even number of digits.");
  }
  const precision = digits.length / 2;
  if (precision > 5) throw new ConvertToolsError("INVALID_MGRS", "MGRS supports at most 5 digits per axis.");
  let unit = 1;
  let x = column;
  let y = row;
  for (let index = 0; index < precision; index += 1) {
    unit *= 10;
    x = x * 10 + Number(digits[index]);
    y = y * 10 + Number(digits[index + precision]);
  }
  if (center) {
    unit *= 2;
    x = 2 * x + 1;
    y = 2 * y + 1;
  }
  const easting = (TILE * x) / unit;
  const northing = (TILE * y) / unit;
  const point = utmUpsInverse(utm ? zone : 0, north, easting, northing, {
    latitudeLimit: false,
  });
  return {
    ...point,
    zone: utm ? zone : 0,
    north,
    easting,
    northing,
    precision,
    cellMetres: 10 ** (5 - precision),
  };
}

/**
 * Inserts spaces between MGRS parts for display: "38 S LC 39187 01405".
 * Returns the normalised input unchanged if it is not MGRS-shaped.
 * @param {string} value
 * @returns {string}
 */
export function formatMgrs(value) {
  const text = String(value);
  if (hasSplitDigits(text)) return upperAscii(text).trim();
  const source = compactCode(text);
  const utm = source.match(/^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z]{2})(\d*)$/);
  const ups = source.match(/^([ABYZ])([A-HJ-NP-Z]{2})(\d*)$/);
  const match = utm || ups;
  if (!match) return source;

  const numeric = match[match.length - 1];
  const prefix = match.slice(1, -1).join(" ");
  if (!numeric) return prefix;
  const split = numeric.length / 2;
  return `${prefix} ${numeric.slice(0, split)} ${numeric.slice(split)}`;
}
