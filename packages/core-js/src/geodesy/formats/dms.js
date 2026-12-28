import { validatePoint } from "../core/numbers.js";
import { ConvertToolsError } from "../../errors.js";
import { upperAscii } from "../../text.js";

const DEGREES = 0;
const MINUTES = 1;
const SECONDS = 2;
// The visible marks GeographicLib knows, with those that word processors insert.
const DEGREE_MARKS = "°º⁰˚∘*dD";
const MINUTE_MARKS = "'′‵´‘’‛ʹˊˋ`mM";
const SECOND_MARKS = "\"″‶˝“”‟ʺ";
const PRIMES = "'′‵´‘’‛ʹˊˋ`"; // two in a row are a seconds mark
const MINUS_SIGNS = "-−‐‑–—"; // hyphen, minus sign, dashes
const NUMBER = /(?:\d+(?:\.\d*)?|\.\d+)/y;

function invalidAngle(message) {
  return new ConvertToolsError("INVALID_ANGLE", message);
}

/**
 * Reads the numbers of an angle without sign and hemisphere. A mark decides
 * what its number is (39' is 39 minutes, 39°30" has no minutes); a number
 * without a mark, or followed by a colon, is the next smaller unit. Units run
 * from degrees to seconds, each at most once. Same rules as GeographicLib's
 * DMS::Decode, plus white space and the letter m.
 */
function readComponents(text) {
  const parts = ["", "", ""];
  let next = DEGREES;
  let position = 0;
  let minuteLetter = false;
  let lastIsUnmarked = false;
  let afterColon = false;
  const skipSpace = () => {
    while (position < text.length && /\s/.test(text[position])) position += 1;
  };

  while (position < text.length) {
    if (next > DEGREES && parts[next - 1].includes(".")) {
      throw invalidAngle("A decimal point is allowed only in the last component.");
    }
    const bareFraction = next > DEGREES && !afterColon && text[position] === ".";
    NUMBER.lastIndex = position;
    const match = NUMBER.exec(text);
    if (!match) {
      throw invalidAngle("Angle must be numbers, each with at most one unit mark.");
    }
    position = NUMBER.lastIndex;
    skipSpace();

    const mark = position < text.length ? text[position] : "";
    let unit = next;
    let marked = true;
    if (mark === "") {
      marked = false;
    } else if (DEGREE_MARKS.includes(mark)) {
      unit = DEGREES;
      position += 1;
    } else if (SECOND_MARKS.includes(mark)) {
      unit = SECONDS;
      position += 1;
    } else if (PRIMES.includes(mark) && position + 1 < text.length && PRIMES.includes(text[position + 1])) {
      unit = SECONDS;
      position += 2;
    } else if (MINUTE_MARKS.includes(mark)) {
      unit = MINUTES;
      position += 1;
      minuteLetter = mark === "m" || mark === "M";
    } else if (mark === ":") {
      position += 1;
    } else {
      marked = false; // another number after white space, or an error above
    }
    if (bareFraction && (lastIsUnmarked || !marked)) {
      // 39°.5 and 39 .5 are 39.5 degrees or 39 degrees and half a minute.
      throw invalidAngle("A number that starts with a point needs its own unit mark.");
    }
    afterColon = mark === ":";
    skipSpace();
    if (mark === ":" && position === text.length) {
      throw invalidAngle("A colon must be followed by a number.");
    }
    if (unit < next || unit > SECONDS) {
      throw invalidAngle("Components must run from degrees to seconds, each at most once.");
    }
    parts[unit] = match[0];
    next = unit + 1;
    lastIsUnmarked = !marked;
  }
  return { parts, ambiguousSeconds: lastIsUnmarked && minuteLetter && next > SECONDS };
}

function componentValue(text, name) {
  if (text === "") return 0;
  const value = Number(text);
  if (!Number.isFinite(value)) {
    throw invalidAngle("Angle contains an invalid number.");
  }
  if (name !== "Degrees" && (text.includes(".") ? value > 60 : value >= 60)) {
    throw invalidAngle(`${name} must be below 60, or at most 60 when written with a decimal point.`);
  }
  return value;
}

export function parseAngle(value, axis) {
  if (typeof value !== "string" && typeof value !== "number") {
    throw invalidAngle("Angle must be a text.");
  }
  let text = String(value).trim().replace(/,/g, ".");
  if (!text) throw invalidAngle("Angle is empty.");

  let hemisphere = "";
  let trailing = false;
  if (/^[NSEWnsew]/.test(text)) {
    hemisphere = text[0];
    text = text.slice(1).trim();
  } else if (/[NSEWnsew]$/.test(text)) {
    hemisphere = text[text.length - 1];
    trailing = true;
    text = text.slice(0, -1).trim();
  }
  if (/[NSEWnsew]/.test(text)) {
    throw invalidAngle(hemisphere
      ? "Angle has multiple hemispheres."
      : "The hemisphere letter must be at the start or at the end.");
  }
  hemisphere = hemisphere.toUpperCase();
  if (hemisphere && !(axis === "latitude" ? "NS" : "EW").includes(hemisphere)) {
    throw invalidAngle("Hemisphere does not match the coordinate axis.");
  }

  const explicitSign = text[0] === "+" ? "+" : text !== "" && MINUS_SIGNS.includes(text[0]) ? "-" : "";
  if (explicitSign) text = text.slice(1);
  if (!text) throw invalidAngle("Angle must contain degrees, minutes or seconds.");
  const { parts, ambiguousSeconds } = readComponents(text);
  if (ambiguousSeconds && trailing && hemisphere === "S") {
    throw invalidAngle(
      "A trailing S after minutes written with m is ambiguous. Use a seconds quote before S for south.",
    );
  }

  const southOrWest = hemisphere === "S" || hemisphere === "W";
  if (hemisphere && (explicitSign === "-" || (explicitSign === "+" && southOrWest))) {
    // -39S is -39 when the letter only repeats the sign, and +39 for
    // GeographicLib, which multiplies the two.
    throw invalidAngle("Use either a sign or a hemisphere letter, not both.");
  }

  const degrees = componentValue(parts[DEGREES], "Degrees");
  const minutes = componentValue(parts[MINUTES], "Minutes");
  const seconds = componentValue(parts[SECONDS], "Seconds");
  const sign = southOrWest || explicitSign === "-" ? -1 : 1;
  const result = sign * (degrees + minutes / 60 + seconds / 3600);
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
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE, INVALID_ARGUMENT (axis)
 */
export function parseNmea(text, axis) {
  if (axis !== "latitude" && axis !== "longitude") {
    throw new ConvertToolsError("INVALID_ARGUMENT", 'Axis must be "latitude" or "longitude".');
  }
  const source = typeof text === "string" ? text.trim() : "";
  if (!source) throw new ConvertToolsError("INVALID_ANGLE", "NMEA angle is empty or not a text.");
  const fields = source.split(",", 3);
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
  const hemisphere = upperAscii(hemisphereText);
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
 * @returns {string} e.g. `39°56.0019000'N`
 * @throws {import("../../errors.js").ConvertToolsError} INVALID_ARGUMENT,
 *   LATITUDE_OUT_OF_RANGE, LONGITUDE_OUT_OF_RANGE, INVALID_PRECISION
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
