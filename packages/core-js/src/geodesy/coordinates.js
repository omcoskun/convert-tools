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
  parseCoordinateNumber,
  pointFromValues,
} from "./core/numbers.js";
import {
  utmUpsForward,
  utmUpsInverse,
} from "./projections/utm-ups.js";
import { ConvertToolsError } from "../errors.js";

const DD_DIGITS = 10;
const DMS_SECOND_DIGITS = 5;
const DDM_MINUTE_DIGITS = 7;
const GRID_METRE_DIGITS = 3;
const GARS_CELL_DEGREES = 1 / 12;
const GEOREF_PRECISION = 4;
// A grid point taken through latitude and longitude comes back within a few
// nanometres; 1 µm is the resolution GeographicLib's MGRS works at.
const SOURCE_GRID_TOLERANCE_METRES = 1e-6;

function pointSource(point) {
  return { ...point, sourceKind: "point" };
}

/**
 * The UTM/UPS coordinates a point was entered with, when they are this
 * point's coordinates in its standard zone; otherwise the projected ones.
 * Entered coordinates are used as they are, so whole metres stay whole
 * instead of coming back a few nanometres short and losing an MGRS digit.
 */
function gridOf(point, projected) {
  const entered = point.sourceGrid;
  return entered != null &&
    entered.zone === projected.zone &&
    entered.north === projected.north &&
    Math.abs(entered.easting - projected.easting) <= SOURCE_GRID_TOLERANCE_METRES &&
    Math.abs(entered.northing - projected.northing) <= SOURCE_GRID_TOLERANCE_METRES
    ? { ...projected, easting: entered.easting, northing: entered.northing }
    : projected;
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
 * Decodes MGRS to the centre of its square.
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
  };
}

/**
 * @param {string | number} zoneValue 0 (UPS) … 60
 * @param {string} hemisphereValue "N" or "S"
 * @param {string | number} eastingValue metres
 * @param {string | number} northingValue metres
 * @returns {import("../types.js").CoordinateSource} with the coordinates
 *   given in `sourceGrid`, which {@link coordinateResults} writes back as
 *   they are
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ZONE,
 *   INVALID_HEMISPHERE, INVALID_NUMBER, GRID_COORDINATE_OUT_OF_RANGE
 */
export function fromUtmUps(zoneValue, hemisphereValue, eastingValue, northingValue) {
  const zoneSource = String(zoneValue).trim();
  if (!/^\d{1,2}$/.test(zoneSource)) {
    throw new ConvertToolsError("INVALID_ZONE", "Zone must be an integer from 0 to 60.");
  }
  const zone = Number(zoneSource);
  if (zone < 0 || zone > 60) {
    throw new ConvertToolsError("INVALID_ZONE", "Zone must be an integer from 0 to 60.");
  }
  const hemisphere = String(hemisphereValue).trim().toUpperCase();
  if (hemisphere !== "N" && hemisphere !== "S") {
    throw new ConvertToolsError("INVALID_HEMISPHERE", "Hemisphere must be N or S.");
  }
  const north = hemisphere === "N";
  const easting = parseCoordinateNumber(eastingValue, "Easting");
  const northing = parseCoordinateNumber(northingValue, "Northing");
  return {
    ...pointSource(utmUpsInverse(zone, north, easting, northing)),
    sourceGrid: { zone, north, easting, northing },
  };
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
 * point's standard zone.
 * @param {import("../types.js").GeoPoint & { sourceKind?: string,
 *   sourceCellMetres?: number, sourceCellDegrees?: number,
 *   sourceGrid?: import("../types.js").GridCoordinate }} point
 * @param {number} [mgrsPrecision=5] 0 … 5
 * @returns {object} `dd`, `dms`, `ddm`, `mgrs`, `utmUps`, `gars`,
 *   `georef` strings and a `resolution` entry per format
 */
export function coordinateResults(point, mgrsPrecision = 5) {
  const { latitude, longitude } = pointFromValues(
    point.latitude,
    point.longitude,
  );
  const precision = Number(mgrsPrecision);
  if (!Number.isInteger(precision) || precision < 0 || precision > 5) {
    throw new ConvertToolsError("INVALID_PRECISION", "MGRS precision must be between 0 and 5.");
  }

  const grid = gridOf(point, utmUpsForward(latitude, longitude));
  const gridPrefix =
    grid.zone === 0
      ? `UPS ${grid.north ? "N" : "S"}`
      : `${grid.zone}${grid.north ? "N" : "S"}`;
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
    utmUps: `${gridPrefix}  ${fixed(grid.easting, GRID_METRE_DIGITS)} E  ${fixed(grid.northing, GRID_METRE_DIGITS)} N`,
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
