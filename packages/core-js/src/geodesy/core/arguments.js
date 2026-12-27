import { ConvertToolsError } from "../../errors.js";
import { parseCoordinateNumber, parseMetres, validatePoint } from "./numbers.js";

/**
 * The hemisphere flag must be a real boolean: a letter would be truthy, so
 * "S" would silently select the northern hemisphere.
 */
export function requireHemisphereFlag(north) {
  if (typeof north !== "boolean") {
    throw new ConvertToolsError("INVALID_HEMISPHERE", "The hemisphere must be true (north) or false (south).");
  }
  return north;
}

/**
 * Easting or northing of a public function. NaN and the infinities pass, as
 * numbers, to the range checks that follow, which refuse them.
 */
export function gridMetres(value, name) {
  return typeof value === "number" ? value : parseMetres(value, name);
}

/**
 * True when the first argument of a function that takes two numbers is one
 * object instead. An array is not: [39, 32] would hide the order again.
 * @param {unknown} value
 */
export function isNamedPoint(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Refuses a named point without latitude or longitude, and an argument left
 * over from the positional call, as in encodeGars(point, 32).
 * @param {{ latitude?: unknown, longitude?: unknown }} point
 * @param {ArrayLike<unknown>} args the arguments of the call
 * @param {number} used how many of them the named form takes
 */
export function requireNamedPoint(point, args, used) {
  if (point.latitude === undefined || point.longitude === undefined) {
    throw new ConvertToolsError("INVALID_ARGUMENT", "A point needs latitude and longitude.");
  }
  for (let index = used; index < args.length; index += 1) {
    if (args[index] !== undefined) {
      throw new ConvertToolsError("INVALID_ARGUMENT", `Argument ${index + 1} is not used after a { latitude, longitude } object.`);
    }
  }
}

/**
 * Latitude and longitude of a named point, for the functions whose positional
 * form takes numbers only. Text is read as coordinateResults reads it; anything
 * else gets the range check, and the error code, of the positional form.
 * @param {{ latitude: unknown, longitude: unknown }} point
 */
export function namedPointValues(point) {
  const read = (value, name) => (typeof value === "string" ? parseCoordinateNumber(value, name) : value);
  return validatePoint(read(point.latitude, "Latitude"), read(point.longitude, "Longitude"));
}

function isPlainObject(value) {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  // The second test recognises Object.prototype of another realm (an iframe)
  // too. Options inherited from any other prototype would be easy to miss.
  return (
    prototype === null ||
    Object.prototype.hasOwnProperty.call(prototype, "hasOwnProperty")
  );
}

/**
 * Refuses anything but a plain object with known keys, so that a misspelt
 * option is not silently ignored.
 * @param {unknown} options
 * @param {readonly string[]} keys
 */
export function requireOptions(options, keys) {
  if (!isPlainObject(options)) {
    throw new ConvertToolsError("INVALID_ARGUMENT", "options must be a plain object.");
  }
  const unknown = Object.keys(options).find((key) => !keys.includes(key));
  if (unknown !== undefined) {
    throw new ConvertToolsError("INVALID_ARGUMENT", `options.${unknown} is not a known option.`);
  }
}
