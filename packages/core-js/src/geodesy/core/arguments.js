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
