import { ConvertToolsError } from "../../errors.js";
import { parseMetres } from "./numbers.js";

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
