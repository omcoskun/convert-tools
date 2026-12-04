import { validatePoint } from "../core/numbers.js";
import { ConvertToolsError } from "../../errors.js";

const HEMISPHERE = /[NSEW]/gi;
const SEPARATORS = /[°ºd:'′’"″]/gi;
const NUMBER_TOKEN = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)/g;

export function parseAngle(value, axis) {
  const rawSource = String(value).trim().replace(/,/g, ".");
  const numberTokens = rawSource.match(NUMBER_TOKEN) || [];
  if (
    axis === "latitude" &&
    /s\s*$/i.test(rawSource) &&
    numberTokens.length >= 3 &&
    /[mM]/.test(rawSource) &&
    !/["″]\s*s\s*$/i.test(rawSource)
  ) {
    throw new ConvertToolsError("INVALID_ANGLE",
      "A trailing S after three components is ambiguous. Use a seconds quote before S for south.",
    );
  }
  const source = rawSource.toUpperCase();
  if (!source) throw new ConvertToolsError("INVALID_ANGLE", "Angle is empty.");

  const hemispheres = source.match(HEMISPHERE) || [];
  if (hemispheres.length > 1) throw new ConvertToolsError("INVALID_ANGLE", "Angle has multiple hemispheres.");
  const hemisphere = hemispheres[0];
  if (
    hemisphere &&
    ((axis === "latitude" && !/[NS]/.test(hemisphere)) ||
      (axis === "longitude" && !/[EW]/.test(hemisphere)))
  ) {
    throw new ConvertToolsError("INVALID_ANGLE", "Hemisphere does not match the coordinate axis.");
  }

  const cleaned = source
    .replace(HEMISPHERE, " ")
    .replace(SEPARATORS, " ")
    .replace(/[m]/gi, " ")
    .trim();
  if (/[^0-9+\-.\s]/.test(cleaned)) {
    throw new ConvertToolsError("INVALID_ANGLE", "Angle contains unsupported characters.");
  }

  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length < 1 || parts.length > 3) {
    throw new ConvertToolsError("INVALID_ANGLE", "Angle must contain degrees, optional minutes and seconds.");
  }
  const numbers = parts.map(Number);
  if (numbers.some((number) => !Number.isFinite(number))) {
    throw new ConvertToolsError("INVALID_ANGLE", "Angle contains an invalid number.");
  }

  const degrees = numbers[0];
  const minutes = numbers.length > 1 ? numbers[1] : 0;
  const seconds = numbers.length > 2 ? numbers[2] : 0;
  const lastIndex = parts.length - 1;
  for (let index = 0; index < lastIndex; index += 1) {
    if (parts[index].includes(".")) {
      throw new ConvertToolsError("INVALID_ANGLE",
        "A decimal point is allowed only in the last component.",
      );
    }
  }
  if (parts.length > 1) {
    const minuteText = parts[1];
    const minuteIsDecimal = minuteText.includes(".");
    if (minuteIsDecimal ? !(minutes >= 0 && minutes <= 60)
      : !(Number.isInteger(minutes) && minutes >= 0 && minutes < 60)) {
      throw new ConvertToolsError("INVALID_ANGLE",
        "Minutes must be below 60, or at most 60 when written with a decimal point.",
      );
    }
  }
  if (parts.length > 2) {
    const secondText = parts[2];
    const secondIsDecimal = secondText.includes(".");
    if (secondIsDecimal ? !(seconds >= 0 && seconds <= 60)
      : !(Number.isInteger(seconds) && seconds >= 0 && seconds < 60)) {
      throw new ConvertToolsError("INVALID_ANGLE",
        "Seconds must be below 60, or at most 60 when written with a decimal point.",
      );
    }
  }
  if (parts.slice(1).some((part) => /^[+-]/.test(part))) {
    throw new ConvertToolsError("INVALID_ANGLE", "Only degrees may have a sign.");
  }

  const numericSign = degrees < 0 || Object.is(degrees, -0) ? -1 : 1;
  const hemisphereSign = /[SW]/.test(hemisphere == null ? "" : hemisphere) ? -1 : 1;
  if (hemisphere && numericSign < 0 && hemisphereSign > 0) {
    throw new ConvertToolsError("INVALID_ANGLE", "The sign conflicts with the hemisphere.");
  }

  const sign = hemisphere ? hemisphereSign : numericSign;
  const result = sign * (Math.abs(degrees) + minutes / 60 + seconds / 3600);
  const maximum = axis === "latitude" ? 90 : 180;
  if (Math.abs(result) > maximum) {
    throw new ConvertToolsError(
      axis === "latitude" ? "LATITUDE_OUT_OF_RANGE" : "LONGITUDE_OUT_OF_RANGE",
      `${axis} is outside its valid range.`,
    );
  }
  return result;
}

// x >= 0 as decimal text with `digits` decimals, rounded exactly (toFixed
// rounds the binary value, not a shorter decimal) and an exact tie to even,
// as printf does. An exact tie is x = k / 2^(digits+1) with k odd.
function exactFixed(x, digits) {
  const text = x.toFixed(digits);
  const scaled = x * 2 ** (digits + 1);
  const last = Number(text[text.length - 1]);
  if (Number.isInteger(scaled) && scaled % 2 === 1 && last % 2 === 1) {
    return text.slice(0, -1) + String(last - 1);
  }
  return text;
}

// As GeographicLib DMS::Encode: the whole degrees are split off first
// (exactly), the rest is turned into minutes or seconds with one rounding
// and written with `digits` decimals (exactFixed); a carry to 60 goes into
// the next component. perDegree is 60 (minutes) or 3600 (seconds).
// Returns the whole degrees, the whole minutes or seconds below a degree
// (0 ... perDegree, already carried) and the decimal fraction text.
function encodeParts(value, perDegree, digits) {
  const magnitude = Math.abs(value);
  const whole = Math.floor(magnitude);
  const text = exactFixed((magnitude - whole) * perDegree, digits);
  const point = text.indexOf(".");
  const units = Number(point < 0 ? text : text.slice(0, point));
  return {
    degrees: whole + Math.floor(units / perDegree),
    units: units % perDegree,
    fraction: point < 0 ? "" : text.slice(point),
  };
}

function isNegative(value) {
  return value < 0 || Object.is(value, -0);
}

function validateAxisValue(value, axis) {
  if (axis !== "latitude" && axis !== "longitude") {
    throw new ConvertToolsError("INVALID_ARGUMENT", 'Axis must be "latitude" or "longitude".');
  }
  const maximum = axis === "latitude" ? 90 : 180;
  if (!Number.isFinite(value) || Math.abs(value) > maximum) {
    throw new ConvertToolsError(
      axis === "latitude" ? "LATITUDE_OUT_OF_RANGE" : "LONGITUDE_OUT_OF_RANGE",
      "Angle is outside its valid range.",
    );
  }
}

function validateDigits(digits) {
  if (!Number.isInteger(digits) || digits < 0 || digits > 9) {
    throw new ConvertToolsError("INVALID_PRECISION", "Angle precision must be between 0 and 9.");
  }
}

/**
 * @param {number} value degrees
 * @param {"latitude" | "longitude"} axis
 * @param {number} [secondDigits=5] 0 … 9
 * @returns {string} e.g. `39°56'00.11400" N`
 * @throws {import("../../errors.js").ConvertToolsError} INVALID_ARGUMENT,
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE, INVALID_PRECISION
 */
export function formatDms(value, axis, secondDigits = 5) {
  validateAxisValue(value, axis);
  validateDigits(secondDigits);
  const { degrees, units, fraction } = encodeParts(value, 3600, secondDigits);
  const minutes = Math.floor(units / 60);
  const seconds = `${String(units % 60).padStart(2, "0")}${fraction}`;
  const degreeWidth = axis === "longitude" ? 3 : 2;
  const hemisphere =
    axis === "latitude"
      ? isNegative(value)
        ? "S"
        : "N"
      : isNegative(value)
        ? "W"
        : "E";
  return `${String(degrees).padStart(degreeWidth, "0")}°${String(minutes).padStart(2, "0")}'${seconds}"${hemisphere}`;
}

/**
 * NMEA 0183 latitude/longitude text, e.g. `3956.0019N` or `03251.5845E`:
 * degrees padded to 2 (latitude) or 3 (longitude) digits, whole minutes to
 * 2 digits, then the hemisphere letter. Rounding and the carry into the next
 * degree are those of {@link formatDdm} at the same digit count.
 * @param {number} value degrees
 * @param {"latitude" | "longitude"} axis
 * @param {number} [minuteDigits=4] 0 … 9
 * @returns {string}
 * @throws {import("../../errors.js").ConvertToolsError} INVALID_ARGUMENT,
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE, INVALID_PRECISION
 */
export function formatNmea(value, axis, minuteDigits = 4) {
  validateAxisValue(value, axis);
  validateDigits(minuteDigits);
  const { degrees, units, fraction } = encodeParts(value, 60, minuteDigits);
  const minutes = `${String(units).padStart(2, "0")}${fraction}`;
  const degreeWidth = axis === "longitude" ? 3 : 2;
  const hemisphere =
    axis === "latitude"
      ? isNegative(value)
        ? "S"
        : "N"
      : isNegative(value)
        ? "W"
        : "E";
  return `${String(degrees).padStart(degreeWidth, "0")}${minutes}${hemisphere}`;
}

/**
 * Parses one NMEA 0183 `ddmm.mmmm` + hemisphere field, e.g. `3956.0019N`,
 * `3956.0019,N`, `3956N` or ` 03251.5845 E `. Latitude needs exactly two
 * degree digits, longitude exactly three; minutes are 00 … 59.999….
 * @param {string} text
 * @param {"latitude" | "longitude"} axis
 * @returns {number} degrees, negative for S or W
 * @throws {import("../../errors.js").ConvertToolsError} INVALID_ANGLE,
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE
 */
export function parseNmea(text, axis) {
  if (axis !== "latitude" && axis !== "longitude") {
    throw new ConvertToolsError("INVALID_ARGUMENT", 'Axis must be "latitude" or "longitude".');
  }
  const source = String(text).trim();
  if (!source) throw new ConvertToolsError("INVALID_ANGLE", "NMEA angle is empty.");
  const fields = source.split(",");
  if (fields.length > 2) {
    throw new ConvertToolsError("INVALID_ANGLE", "NMEA angle has more than two comma-separated fields.");
  }
  let numberText;
  let hemisphereText;
  if (fields.length === 2) {
    numberText = fields[0].trim();
    hemisphereText = fields[1].trim();
  } else {
    const match = /^(\d+(?:\.\d+)?)\s*([A-Za-z])$/.exec(source);
    if (!match) {
      throw new ConvertToolsError("INVALID_ANGLE", "NMEA angle has no hemisphere letter or has a sign.");
    }
    numberText = match[1];
    hemisphereText = match[2];
  }
  const hemisphere = hemisphereText.toUpperCase();
  const validHemisphere = axis === "latitude" ? /^[NS]$/ : /^[EW]$/;
  if (!validHemisphere.test(hemisphere)) {
    throw new ConvertToolsError("INVALID_ANGLE", "NMEA hemisphere does not match the coordinate axis.");
  }
  if (!/^\d+(?:\.\d+)?$/.test(numberText)) {
    throw new ConvertToolsError("INVALID_ANGLE", "NMEA angle contains unsupported characters or a sign.");
  }
  const point = numberText.indexOf(".");
  const wholeDigits = point < 0 ? numberText.length : point;
  const expectedDigits = axis === "latitude" ? 4 : 5;
  if (wholeDigits !== expectedDigits) {
    throw new ConvertToolsError("INVALID_ANGLE",
      `NMEA ${axis} needs ${expectedDigits} digits before the minute decimal point.`,
    );
  }
  const degrees = Number(numberText.slice(0, expectedDigits - 2));
  const minutes = Number(numberText.slice(expectedDigits - 2));
  if (!(minutes < 60)) {
    throw new ConvertToolsError("INVALID_ANGLE", "NMEA minutes must be in [0, 60).");
  }
  const sign = hemisphere === "S" || hemisphere === "W" ? -1 : 1;
  const result = sign * (degrees + minutes / 60);
  const maximum = axis === "latitude" ? 90 : 180;
  if (Math.abs(result) > maximum) {
    throw new ConvertToolsError(
      axis === "latitude" ? "LATITUDE_OUT_OF_RANGE" : "LONGITUDE_OUT_OF_RANGE",
      `${axis} is outside its valid range.`,
    );
  }
  return result;
}

/**
 * @param {number} value degrees
 * @param {"latitude" | "longitude"} axis
 * @param {number} [minuteDigits=7] 0 … 9
 * @returns {string}
 */
export function formatDdm(value, axis, minuteDigits = 7) {
  validateAxisValue(value, axis);
  validateDigits(minuteDigits);
  const { degrees, units, fraction } = encodeParts(value, 60, minuteDigits);
  const minutes = `${String(units).padStart(2, "0")}${fraction}`;
  const degreeWidth = axis === "longitude" ? 3 : 2;
  const hemisphere =
    axis === "latitude"
      ? isNegative(value)
        ? "S"
        : "N"
      : isNegative(value)
        ? "W"
        : "E";
  return `${String(degrees).padStart(degreeWidth, "0")}°${minutes}'${hemisphere}`;
}

export function parseCoordinatePair(latitude, longitude) {
  return validatePoint(
    parseAngle(latitude, "latitude"),
    parseAngle(longitude, "longitude"),
  );
}
