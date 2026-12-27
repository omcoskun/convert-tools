import { transformCrs } from "./projections/crs.js";
import {
  formatDdm,
  formatDms,
  formatNmea,
  parseCoordinatePair,
  parseNmea,
} from "./formats/dms.js";
import {
  decodeGars,
  encodeGars,
} from "./grids/gars.js";
import {
  decodeGeoref,
  encodeGeoref,
} from "./grids/georef.js";
import {
  decodeMgrs,
  encodeGridAsMgrs,
  encodeMgrs,
  encodeMgrsFromUtmUps,
  formatMgrs,
} from "./grids/mgrs.js";
import {
  fixed,
  parseMetres,
  pointFromValues,
} from "./core/numbers.js";
import {
  utmUpsForward,
  utmUpsInverse,
} from "./projections/utm-ups.js";
import { ConvertToolsError } from "../errors.js";
import { upperAscii } from "../text.js";

const DD_DIGITS = 10;
const DMS_SECOND_DIGITS = 5;
const DDM_MINUTE_DIGITS = 7;
const GRID_METRE_DIGITS = 3;
const GARS_CELL_DEGREES = 1 / 12;
const GEOREF_PRECISION = 4;
// A grid point taken through latitude and longitude comes back within a few
// nanometres; 1 µm is the resolution GeographicLib's MGRS works at.
const SOURCE_GRID_TOLERANCE_METRES = 1e-6;
const UTM_FALSE_NORTHING = 10000000;
const LATITUDE_BANDS = "CDEFGHJKLMNPQRSTUVWX";
// About 1.1 m: a coordinate written in whole metres can fall just outside the
// band it was taken from. The limits of UTM itself, 80°S and 84°N, stay.
const BAND_TOLERANCE_DEGREES = 1e-5;
// Length of a degree of latitude at the equator, where it is shortest.
const MIN_METRES_PER_DEGREE = 110574;

function pointSource(point) {
  return { ...point, sourceKind: "point" };
}

// Northing counted from the equator, so that the equator is the same line as
// 0 m north and as 10 000 000 m south.
function signedNorthing(grid) {
  return grid.zone !== 0 && !grid.north ? grid.northing - UTM_FALSE_NORTHING : grid.northing;
}

/**
 * The UTM/UPS coordinates of a point. Those it was entered with are used as
 * they are, so whole metres stay whole instead of coming back a few
 * nanometres short and losing an MGRS digit:
 * - the centre of an MGRS square keeps the zone of the code, even where the
 *   centre lies in the neighbouring zone (as GeoConvert does);
 * - entered UTM/UPS coordinates are kept when they are the point's coordinates
 *   in its standard zone.
 * A point whose latitude or longitude was changed afterwards is projected.
 */
function gridOf(point, latitude, longitude) {
  const entered = point.sourceGrid;
  if (entered == null) return utmUpsForward(latitude, longitude);
  if (
    !Number.isInteger(entered.zone) ||
    typeof entered.north !== "boolean" ||
    !Number.isFinite(entered.easting) ||
    !Number.isFinite(entered.northing)
  ) {
    // Numbers that became text on the way would lose the last MGRS digit.
    throw new ConvertToolsError("INVALID_ARGUMENT", "sourceGrid must have a whole zone, a boolean north and numeric metres.");
  }
  if (point.sourceKind === "cell") {
    const centre = utmUpsInverse(
      entered.zone,
      entered.north,
      entered.easting,
      entered.northing,
      { latitudeLimit: false },
    );
    if (centre.latitude === latitude && centre.longitude === longitude) return entered;
  }
  const projected = utmUpsForward(latitude, longitude);
  return entered.zone === projected.zone &&
    (entered.zone !== 0 || entered.north === projected.north) &&
    Math.abs(entered.easting - projected.easting) <= SOURCE_GRID_TOLERANCE_METRES &&
    Math.abs(signedNorthing(entered) - signedNorthing(projected)) <= SOURCE_GRID_TOLERANCE_METRES
    ? entered
    : projected;
}

function mgrsPrecisionOf(value) {
  const precision = typeof value === "string" && /^[0-5]$/.test(value) ? Number(value) : value;
  if (!Number.isInteger(precision) || precision < 0 || precision > 5) {
    throw new ConvertToolsError("INVALID_PRECISION", "MGRS precision must be between 0 and 5.");
  }
  return precision;
}

function parseZone(value, minimum) {
  const source = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  const zone = /^\d{1,2}$/.test(source) ? Number(source) : NaN;
  if (!(zone >= minimum && zone <= 60)) {
    throw new ConvertToolsError("INVALID_ZONE", `Zone must be an integer from ${minimum} to 60.`);
  }
  return zone;
}

function parseLetter(value) {
  return typeof value === "string" ? upperAscii(value.trim()) : "";
}

function gridPointSource(zone, north, easting, northing) {
  return {
    ...pointSource(utmUpsInverse(zone, north, easting, northing)),
    sourceGrid: { zone, north, easting, northing },
  };
}

/**
 * @param {number | string} latitude
 * @param {number | string} longitude
 * @returns {import("../types.js").CoordinateSource}
 * @throws {import("../errors.js").ConvertToolsError} INVALID_NUMBER,
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE
 */
export function fromDecimalDegrees(latitude, longitude) {
  return pointSource(pointFromValues(latitude, longitude));
}

/**
 * Parses degree-minute-second text, e.g. fromDms(`39°56'00.114"N`, `32°51'35.071"E`).
 * A unit mark decides what its number is: `39°30"` is 39 degrees 30 seconds and
 * `39'` is 39 minutes. Numbers without marks are degrees, minutes, seconds in
 * that order. A sign and a hemisphere letter together are refused, except a
 * plus with N or E.
 * @param {string} latitude
 * @param {string} longitude
 * @returns {import("../types.js").CoordinateSource}
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ANGLE,
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE
 */
export function fromDms(latitude, longitude) {
  return pointSource(parseCoordinatePair(latitude, longitude));
}

/**
 * Parses degree-decimal-minute text; same rules as {@link fromDms}.
 * @param {string} latitude
 * @param {string} longitude
 * @returns {import("../types.js").CoordinateSource}
 */
export function fromDdm(latitude, longitude) {
  return pointSource(parseCoordinatePair(latitude, longitude));
}

/**
 * Parses NMEA 0183 position fields, e.g. fromNmea(`3956.0019N`, `03251.5845E`).
 * @param {string} latitude `ddmm.mmmm` + N/S
 * @param {string} longitude `dddmm.mmmm` + E/W
 * @returns {import("../types.js").CoordinateSource}
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ANGLE,
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE
 */
export function fromNmea(latitude, longitude) {
  return pointSource({
    latitude: parseNmea(latitude, "latitude"),
    longitude: parseNmea(longitude, "longitude"),
  });
}

/**
 * Decodes MGRS to the centre of its square. The square's grid coordinates go
 * along in `sourceGrid`, so {@link coordinateResults} writes the same digits
 * and zone again at any precision.
 * @param {string} value
 * @returns {import("../types.js").CoordinateSource}
 * @throws {import("../errors.js").ConvertToolsError} INVALID_MGRS,
 *   MGRS_SQUARE_NOT_IN_BAND, GRID_COORDINATE_OUT_OF_RANGE
 */
export function fromMgrs(value) {
  const decoded = decodeMgrs(value, true);
  return {
    latitude: decoded.latitude,
    longitude: decoded.longitude,
    sourceKind: "cell",
    sourceCellMetres: decoded.cellMetres,
    sourceGrid: {
      zone: decoded.zone,
      north: decoded.north,
      easting: decoded.easting,
      northing: decoded.northing,
    },
  };
}

/**
 * UTM or UPS coordinates with a hemisphere letter. S is south, not latitude
 * band S: Turkey is in bands S and T, so "36S 500000 4420370" copied from a map
 * means the band there and must go to {@link fromUtmBand}.
 * @param {string | number} zoneValue 0 (UPS) … 60
 * @param {string} hemisphereValue "N" or "S"
 * @param {string | number} eastingValue metres; "500,000" is refused, because
 *   the comma can be a decimal or a thousands separator
 * @param {string | number} northingValue metres
 * @returns {import("../types.js").CoordinateSource} with the coordinates
 *   given in `sourceGrid`, which {@link coordinateResults} writes back as
 *   they are
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ZONE,
 *   INVALID_HEMISPHERE, INVALID_NUMBER, GRID_COORDINATE_OUT_OF_RANGE
 */
export function fromUtmUps(zoneValue, hemisphereValue, eastingValue, northingValue) {
  const zone = parseZone(zoneValue, 0);
  const hemisphere = parseLetter(hemisphereValue);
  if (hemisphere !== "N" && hemisphere !== "S") {
    throw new ConvertToolsError("INVALID_HEMISPHERE",
      "Hemisphere must be N or S. Use fromUtmBand for a latitude band letter.",
    );
  }
  return gridPointSource(
    zone,
    hemisphere === "N",
    parseMetres(eastingValue, "Easting"),
    parseMetres(northingValue, "Northing"),
  );
}

/**
 * UTM coordinates with a latitude band letter, as printed on maps and by GPS
 * receivers: "36S 500000 4420370" is 39.93° north. The band gives the
 * hemisphere, and the point must lie in it (within about a metre), so a
 * mistyped letter or northing is refused instead of moving the point.
 * @param {string | number} zoneValue 1 … 60
 * @param {string} bandValue C … X without I and O
 * @param {string | number} eastingValue metres
 * @param {string | number} northingValue metres
 * @returns {import("../types.js").CoordinateSource} as {@link fromUtmUps}
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ZONE,
 *   INVALID_BAND, INVALID_NUMBER, GRID_COORDINATE_OUT_OF_RANGE
 */
export function fromUtmBand(zoneValue, bandValue, eastingValue, northingValue) {
  const zone = parseZone(zoneValue, 1);
  const letter = parseLetter(bandValue);
  const band = letter.length === 1 ? LATITUDE_BANDS.indexOf(letter) : -1;
  if (band < 0) {
    throw new ConvertToolsError("INVALID_BAND", "Latitude band must be a letter from C to X without I and O.");
  }
  const point = gridPointSource(
    zone,
    band >= LATITUDE_BANDS.length / 2,
    parseMetres(eastingValue, "Easting"),
    parseMetres(northingValue, "Northing"),
  );
  const south = -80 + 8 * band;
  const north = letter === "X" ? 84 : south + 8;
  if (
    point.latitude < south - BAND_TOLERANCE_DEGREES ||
    point.latitude > north + BAND_TOLERANCE_DEGREES
  ) {
    throw new ConvertToolsError("INVALID_BAND", `The point is not in latitude band ${letter}.`);
  }
  return point;
}

/**
 * Decodes GARS to the centre of its cell.
 * @param {string} value
 * @returns {import("../types.js").CoordinateSource}
 * @throws {import("../errors.js").ConvertToolsError} INVALID_GARS
 */
export function fromGars(value) {
  const decoded = decodeGars(value);
  return {
    latitude: decoded.latitude,
    longitude: decoded.longitude,
    sourceKind: "area",
    sourceCellDegrees: decoded.cellDegrees,
  };
}

/**
 * Decodes GEOREF to the centre of its cell.
 * @param {string} value
 * @returns {import("../types.js").CoordinateSource}
 * @throws {import("../errors.js").ConvertToolsError} INVALID_GEOREF
 */
export function fromGeoref(value) {
  const decoded = decodeGeoref(value);
  return {
    latitude: decoded.latitude,
    longitude: decoded.longitude,
    sourceKind: "cell",
    sourceCellDegrees: decoded.cellDegrees,
  };
}

/**
 * Formats one point in every supported notation, with the resolution of
 * each format. A point from {@link fromUtmUps} keeps the easting and northing
 * it was entered with in `utmUps` and `mgrs`, as long as they are in the
 * point's standard zone; a point from {@link fromMgrs} keeps those of its
 * square and the zone of the code (`utmUps` turns to UPS when the centre lies
 * beyond 80°S or 84°N). When the point stands for a cell larger than
 * the MGRS square written, `mgrsFinerThanSource` is true: the extra digits are
 * those of the cell's centre, not a more accurate position.
 * @param {import("../types.js").GeoPoint & { sourceKind?: string,
 *   sourceCellMetres?: number, sourceCellDegrees?: number,
 *   sourceGrid?: import("../types.js").GridCoordinate }} point
 * @param {number | string} [mgrsPrecision=5] 0 … 5. Call it with one point at
 *   a time: points.map(coordinateResults) would pass the index here.
 * @returns {object} `dd`, `dms`, `ddm`, `mgrs`, `utmUps`, `gars`,
 *   `georef` strings and a `resolution` entry per format
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ARGUMENT,
 *   INVALID_NUMBER, LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE,
 *   INVALID_PRECISION, INVALID_ZONE and GRID_COORDINATE_OUT_OF_RANGE (sourceGrid)
 */
export function coordinateResults(point, mgrsPrecision = 5) {
  if (point === null || typeof point !== "object") {
    throw new ConvertToolsError("INVALID_ARGUMENT", "Point must be an object with latitude and longitude.");
  }
  const { latitude, longitude } = pointFromValues(
    point.latitude,
    point.longitude,
  );
  const precision = mgrsPrecisionOf(mgrsPrecision);

  const grid = gridOf(point, latitude, longitude);
  // The centre of a coarse square can lie beyond 80°S or 84°N, where UTM ends:
  // write its UPS coordinates, which fromUtmUps reads back.
  const beyondUtm = grid.zone !== 0 && !(latitude >= -80 && latitude < 84);
  const written = beyondUtm ? utmUpsForward(latitude, longitude) : grid;
  const gridPrefix =
    written.zone === 0
      ? `UPS ${written.north ? "N" : "S"}`
      : `${written.zone}${written.north ? "N" : "S"}`;
  const ddStepDegrees = 10 ** -DD_DIGITS;
  const dmsStepDegrees = 10 ** -DMS_SECOND_DIGITS / 3600;
  const ddmStepDegrees = 10 ** -DDM_MINUTE_DIGITS / 60;
  const mgrsCellMetres = 10 ** (5 - precision);
  const gridStepMetres = 10 ** -GRID_METRE_DIGITS;
  const georefCellDegrees =
    10 ** (2 - GEOREF_PRECISION) / 60;
  return {
    latitude,
    longitude,
    dd: `${fixed(latitude, DD_DIGITS)}, ${fixed(longitude, DD_DIGITS)}`,
    dms: `${formatDms(latitude, "latitude", DMS_SECOND_DIGITS)}  ${formatDms(longitude, "longitude", DMS_SECOND_DIGITS)}`,
    ddm: `${formatDdm(latitude, "latitude", DDM_MINUTE_DIGITS)}  ${formatDdm(longitude, "longitude", DDM_MINUTE_DIGITS)}`,
    mgrs: formatMgrs(encodeGridAsMgrs(grid, latitude, precision)),
    utmUps: `${gridPrefix}  ${fixed(written.easting, GRID_METRE_DIGITS)} E  ${fixed(written.northing, GRID_METRE_DIGITS)} N`,
    gars: encodeGars(longitude, latitude),
    georef: encodeGeoref(longitude, latitude, GEOREF_PRECISION),
    resolution: {
      dd: {
        kind: "angular-rounding",
        stepDegrees: ddStepDegrees,
        maximumErrorDegrees: ddStepDegrees / 2,
      },
      dms: {
        kind: "angular-rounding",
        stepDegrees: dmsStepDegrees,
        maximumErrorDegrees: dmsStepDegrees / 2,
      },
      ddm: {
        kind: "angular-rounding",
        stepDegrees: ddmStepDegrees,
        maximumErrorDegrees: ddmStepDegrees / 2,
      },
      mgrs: {
        kind: "grid-cell",
        cellMetres: mgrsCellMetres,
        decodedPoint: "cell-center",
        maximumCenterOffsetMetres:
          mgrsCellMetres * Math.SQRT1_2,
      },
      utmUps: {
        kind: "grid-rounding",
        stepMetres: gridStepMetres,
        maximumErrorMetresPerAxis: gridStepMetres / 2,
      },
      gars: {
        kind: "angular-cell",
        cellDegrees: GARS_CELL_DEGREES,
        decodedPoint: "cell-center",
        maximumCenterOffsetDegreesPerAxis:
          GARS_CELL_DEGREES / 2,
      },
      georef: {
        kind: "angular-cell",
        cellDegrees: georefCellDegrees,
        decodedPoint: "cell-center",
        maximumCenterOffsetDegreesPerAxis:
          georefCellDegrees / 2,
      },
    },
    sourceKind: point.sourceKind == null ? "point" : point.sourceKind,
    sourceCellMetres: point.sourceCellMetres,
    sourceCellDegrees: point.sourceCellDegrees,
    mgrsFinerThanSource:
      point.sourceCellMetres > mgrsCellMetres ||
      point.sourceCellDegrees * MIN_METRES_PER_DEGREE > mgrsCellMetres,
  };
}

export {
  decodeGars,
  decodeGeoref,
  decodeMgrs,
  encodeGars,
  encodeGeoref,
  encodeMgrs,
  encodeMgrsFromUtmUps,
  formatDdm,
  formatDms,
  formatNmea,
  parseNmea,
  transformCrs,
  utmUpsForward,
  utmUpsInverse,
};
export {
  normalizeEpsg,
  SUPPORTED_CRS,
} from "./projections/crs.js";
