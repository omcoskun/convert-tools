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
  gridOf,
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
import { requireWgs84 } from "./core/arguments.js";
import { ConvertToolsError } from "../errors.js";
import { upperAscii } from "../text.js";

const DD_DIGITS = 10;
const DMS_SECOND_DIGITS = 5;
const DDM_MINUTE_DIGITS = 7;
const GRID_METRE_DIGITS = 3;
const GARS_CELL_DEGREES = 1 / 12;
const GEOREF_PRECISION = 4;
const LATITUDE_BANDS = "CDEFGHJKLMNPQRSTUVWX";
// About 1.1 m: a coordinate written in whole metres can fall just outside the
// band it was taken from. The limits of UTM itself, 80°S and 84°N, stay.
const BAND_TOLERANCE_DEGREES = 1e-5;
// Northings of latitude band S, 32°N to 40°N, lie between these at every
// easting UTM accepts (about 3,540,435 m to 4,444,213 m).
const BAND_S_NORTHINGS = [3500000, 4500000];
// Length of a degree of latitude at the equator, where it is shortest.
const MIN_METRES_PER_DEGREE = 110574;

function pointSource(point) {
  return { ...point, sourceKind: "point" };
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
 * @returns {import("../types.js").PointSource}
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
 * @param {string | number} latitude a number is decimal degrees
 * @param {string | number} longitude
 * @returns {import("../types.js").PointSource}
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ANGLE,
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE
 */
export function fromDms(latitude, longitude) {
  return pointSource(parseCoordinatePair(latitude, longitude));
}

/**
 * Parses degree-decimal-minute text; same rules as {@link fromDms}.
 * @param {string | number} latitude a number is decimal degrees
 * @param {string | number} longitude
 * @returns {import("../types.js").PointSource}
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ANGLE,
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE
 */
export function fromDdm(latitude, longitude) {
  return pointSource(parseCoordinatePair(latitude, longitude));
}

/**
 * Parses NMEA 0183 position fields, e.g. fromNmea(`3956.0019N`, `03251.5845E`).
 * @param {string} latitude `ddmm.mmmm` + N/S
 * @param {string} longitude `dddmm.mmmm` + E/W
 * @returns {import("../types.js").PointSource}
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
 * @returns {import("../types.js").MgrsSource}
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

function isInBand(latitude, letter) {
  const south = -80 + 8 * LATITUDE_BANDS.indexOf(letter);
  const north = letter === "X" ? 84 : south + 8;
  return latitude >= south - BAND_TOLERANCE_DEGREES && latitude <= north + BAND_TOLERANCE_DEGREES;
}

/** Whether zone, easting and northing are also a point of latitude band S. */
function fitsBandS(zone, easting, northing) {
  return zone !== 0 &&
    northing > BAND_S_NORTHINGS[0] && northing < BAND_S_NORTHINGS[1] &&
    isInBand(utmUpsInverse(zone, true, easting, northing).latitude, "S");
}

/**
 * UTM or UPS coordinates with a hemisphere. Write it as a word: the letter S is
 * also latitude band S, where southern Turkey lies. "36S 304024 4085894" copied
 * from a map is 37° north and must go to {@link fromUtmBand}; read as south it
 * would be a point 10,000 km away. So "S" is refused where the same numbers fit
 * band S too (southern points from about 50° to 58°), and is south elsewhere.
 * @param {string | number} zoneValue 0 (UPS) … 60
 * @param {string} hemisphereValue "north" or "south"; "N" and "S" for short
 * @param {string | number} eastingValue metres; "500,000" is refused, because
 *   the comma can be a decimal or a thousands separator
 * @param {string | number} northingValue metres
 * @returns {import("../types.js").GridPointSource} with the coordinates
 *   given in `sourceGrid`, which {@link coordinateResults} writes back as
 *   they are
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ZONE,
 *   INVALID_HEMISPHERE, INVALID_NUMBER, GRID_COORDINATE_OUT_OF_RANGE,
 *   AMBIGUOUS_HEMISPHERE
 */
export function fromUtmUps(zoneValue, hemisphereValue, eastingValue, northingValue) {
  const zone = parseZone(zoneValue, 0);
  const hemisphere = parseLetter(hemisphereValue);
  const north = hemisphere === "N" || hemisphere === "NORTH";
  if (!north && hemisphere !== "S" && hemisphere !== "SOUTH") {
    throw new ConvertToolsError("INVALID_HEMISPHERE",
      "Hemisphere must be north, south, N or S. Use fromUtmBand for a latitude band letter.",
    );
  }
  const point = gridPointSource(
    zone,
    north,
    parseMetres(eastingValue, "Easting"),
    parseMetres(northingValue, "Northing"),
  );
  const { easting, northing } = point.sourceGrid;
  if (hemisphere === "S" && fitsBandS(zone, easting, northing)) {
    throw new ConvertToolsError("AMBIGUOUS_HEMISPHERE",
      "S can be south or latitude band S here. Write \"south\", or use fromUtmBand for the band.",
    );
  }
  return point;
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
 * @returns {import("../types.js").GridPointSource} as {@link fromUtmUps}
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ZONE,
 *   INVALID_BAND, INVALID_NUMBER, GRID_COORDINATE_OUT_OF_RANGE
 */
export function fromUtmBand(zoneValue, bandValue, eastingValue, northingValue) {
  const zone = parseZone(zoneValue, 1);
  const letter = parseLetter(bandValue);
  const band = letter.length === 1 ? LATITUDE_BANDS.indexOf(letter) : -1;
  if (band < 0) {
    throw new ConvertToolsError("INVALID_BAND", "Latitude band must be a letter from C to X without I and O. Use fromUtmUps for north or south.");
  }
  const point = gridPointSource(
    zone,
    band >= LATITUDE_BANDS.length / 2,
    parseMetres(eastingValue, "Easting"),
    parseMetres(northingValue, "Northing"),
  );
  if (!isInBand(point.latitude, letter)) {
    throw new ConvertToolsError("INVALID_BAND", `The point is not in latitude band ${letter}.`);
  }
  return point;
}

/** The field without its axis label ("304024mE", "304024E"), or null if it has none. */
function withoutLabel(field, letter) {
  const text = upperAscii(field);
  if (!text.endsWith(letter)) return null;
  return field.slice(0, text.endsWith(`M${letter}`) ? -2 : -1);
}

// Three slips in a UTM text that would still be read as numbers, of a point far
// away: a comma or dot in front of a number (it was meant to separate the two),
// a comma that joins easting and northing, and an easting below 1 km, which is
// the first group of "304 024" or the thousands dot of "304.024". No real UTM or
// UPS easting is that small; with the labels E and N it is taken as written.
const MISPLACED_COMMA = /^[+-]?[.,]|,\d{6}/;
const SHORT_EASTING = /^[+-]?\d{1,3}(?:[.,]\d*)?$/;

/** The easting and northing texts of what follows zone and letter, or null. */
function metreFields(fields) {
  let metres = fields;
  if (fields.length === 4 || fields.length === 6) {
    // 304024 E  4085894 N, or 304024 m E  4085894 m N
    const half = fields.length / 2;
    const labels = [fields.slice(1, half).join(""), fields.slice(half + 1).join("")];
    if (withoutLabel(labels[0], "E") !== "" || withoutLabel(labels[1], "N") !== "") return null;
    metres = [fields[0], fields[half]];
  } else if (fields.length === 2) {
    const easting = withoutLabel(fields[0], "E");
    const northing = withoutLabel(fields[1], "N");
    if (easting !== null && northing !== null) metres = [easting, northing];
    else if (easting !== null || northing !== null || SHORT_EASTING.test(fields[0])) return null;
  } else {
    return null;
  }
  return metres.some((field) => MISPLACED_COMMA.test(field)) ? null : metres;
}

/**
 * UTM or UPS coordinates in one text: zone, hemisphere, easting, northing, as
 * in "36N 304024 4085894", "21south 400357 4257699" and "UPS N 2000000
 * 1500000", or as {@link coordinateResults} writes them in `utmUps`. The metres
 * can carry the labels E and N, or mE and mN, both or neither. A text whose
 * comma or spaces leave open where a number ends is refused.
 *
 * The letter can also be a latitude band, as on maps: "35T 666000 4540000" is
 * read by {@link fromUtmBand}. N is north and S is south as in
 * {@link fromUtmUps}, so "36S 304024 4085894" is refused: it can be south or
 * band S. Ask which one is meant, then write "36south …" or call fromUtmBand.
 * @param {string} value
 * @returns {import("../types.js").GridPointSource} as {@link fromUtmUps}
 * @throws {import("../errors.js").ConvertToolsError} INVALID_UTM, INVALID_ZONE,
 *   INVALID_HEMISPHERE, INVALID_NUMBER, GRID_COORDINATE_OUT_OF_RANGE,
 *   AMBIGUOUS_HEMISPHERE, INVALID_BAND
 */
export function fromUtmText(value) {
  const fields = typeof value === "string" ? value.trim().split(/\s+/) : [""];
  const head = /^(\d+|UPS)([A-Z]*)$/.exec(upperAscii(fields[0]));
  const attached = head !== null && head[2] !== "";
  const letters = attached ? head[2] : upperAscii(fields[1] || "");
  const metres = metreFields(fields.slice(attached ? 1 : 2));
  if (head === null || !/^[A-Z]+$/.test(letters) || metres === null) {
    throw new ConvertToolsError("INVALID_UTM",
      "UTM text must be zone, hemisphere, easting and northing: \"36N 500000 4420370\", or \"UPS N 2000000 2000000\".",
    );
  }
  const zone = head[1];
  if (zone === "UPS") return fromUtmUps(0, letters, ...metres);
  const isBand = letters.length === 1 && !"NS".includes(letters) && LATITUDE_BANDS.includes(letters);
  return (isBand ? fromUtmBand : fromUtmUps)(zone, letters, ...metres);
}

/**
 * Decodes GARS to the centre of its cell.
 * @param {string} value
 * @returns {import("../types.js").GarsSource}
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
 * @returns {import("../types.js").GeorefSource}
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
 * point's standard zone; a point from {@link fromMgrs} or decodeMgrs keeps
 * those of its square and the zone of the code (`utmUps` turns to UPS when the
 * point lies beyond 80°S or 84°N). When the point stands for a cell larger than
 * the MGRS square written, `mgrsFinerThanSource` is true: the extra digits are
 * those of the cell's centre, not a more accurate position. A result of
 * decodeMgrs does not count as such a cell: use fromMgrs to have it marked.
 * @param {import("../types.js").CoordinateInput} point
 * @param {number | string} [mgrsPrecision=5] 0 … 5. Call it with one point at
 *   a time: points.map(coordinateResults) would pass the index here.
 * @returns {import("../types.js").CoordinateResults} `dd`, `dms`, `ddm`,
 *   `mgrs`, `utmUps`, `gars`, `georef` strings and a `resolution` entry per
 *   format
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ARGUMENT,
 *   INVALID_NUMBER, LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE,
 *   INVALID_PRECISION, INVALID_ZONE and GRID_COORDINATE_OUT_OF_RANGE (grid
 *   coordinates of an MGRS square that were changed), UNSUPPORTED_CRS when the
 *   point has a `crs` other than WGS 84
 */
export function coordinateResults(point, mgrsPrecision = 5) {
  if (point === null || typeof point !== "object") {
    throw new ConvertToolsError("INVALID_ARGUMENT", "Point must be an object with latitude and longitude.");
  }
  requireWgs84(point);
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
  // "21S" would also be latitude band S, 10,000 km away; no band is called N
  // that is not north, and UPS has no bands with these letters.
  const gridPrefix =
    written.zone === 0
      ? `UPS ${written.north ? "N" : "S"}`
      : `${written.zone}${written.north ? "N" : "south"}`;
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
