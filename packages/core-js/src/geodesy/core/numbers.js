import { ConvertToolsError } from "../../errors.js";

export const DEGREE = Math.PI / 180;
export const RADIAN = 180 / Math.PI;

const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const COMMA_GROUPS = /^[+-]?[1-9]\d{0,2}(?:,\d{3})+$/;

/**
 * Reads a number or a decimal text; the text may use a decimal comma. Any
 * other type is refused, so null, "", [] and booleans never become 0 or 1.
 */
export function parseCoordinateNumber(value, name) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new ConvertToolsError("INVALID_NUMBER", `${name} is not finite.`);
    }
    return value;
  }
  const source = typeof value === "string" ? value.trim().replace(",", ".") : "";
  if (!DECIMAL.test(source)) {
    throw new ConvertToolsError("INVALID_NUMBER", `${name} is not a valid number.`);
  }

  const result = Number(source);
  if (!Number.isFinite(result)) {
    throw new ConvertToolsError("INVALID_NUMBER", `${name} is not finite.`);
  }
  return result;
}

/**
 * {@link parseCoordinateNumber} for metres. "500,000" is refused: it is five
 * hundred metres with a decimal comma and five hundred kilometres with a
 * thousands comma, and nothing in the text tells which.
 */
export function parseMetres(value, name) {
  if (typeof value === "string" && COMMA_GROUPS.test(value.trim())) {
    throw new ConvertToolsError("INVALID_NUMBER",
      `${name} is ambiguous: the comma can be a decimal or a thousands separator. Write it without the comma, or with a decimal point.`,
    );
  }
  return parseCoordinateNumber(value, name);
}

export function validatePoint(latitude, longitude) {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new ConvertToolsError("LATITUDE_OUT_OF_RANGE", "Latitude must be between -90 and 90.");
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new ConvertToolsError("LONGITUDE_OUT_OF_RANGE", "Longitude must be between -180 and 180.");
  }
  return { latitude, longitude };
}

export function pointFromValues(latitude, longitude) {
  return validatePoint(
    parseCoordinateNumber(latitude, "Latitude"),
    parseCoordinateNumber(longitude, "Longitude"),
  );
}

/** Latitude, longitude and height; every value is read before a range is checked. */
export function geodeticFromValues(latitudeValue, longitudeValue, heightValue) {
  const latitude = parseCoordinateNumber(latitudeValue, "Latitude");
  const longitude = parseCoordinateNumber(longitudeValue, "Longitude");
  const height = parseMetres(heightValue, "Height");
  validatePoint(latitude, longitude);
  return { latitude, longitude, height };
}

export function normalizeLongitude(longitude) {
  if (longitude >= -180 && longitude <= 180) {
    return longitude;
  }

  const normalized = ((longitude + 180) % 360 + 360) % 360 - 180;
  return normalized === -180 && longitude > 0 ? 180 : normalized;
}

export function fixed(value, digits) {
  const normalized = Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value;
  return normalized.toFixed(digits);
}

export function compactNumber(value, digits = 10) {
  const text = fixed(value, digits);
  // Nine numbers in ten have nothing to cut off.
  return text.endsWith("0") ? text.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "") : text;
}
