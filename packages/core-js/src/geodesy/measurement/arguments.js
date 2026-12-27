// Internal module: argument checks shared by the biaxial geodesic functions.
import { WGS84 } from "../core/ellipsoid.js";
import { parseCoordinateNumber, validatePoint } from "../core/numbers.js";
import { ConvertToolsError } from "../../errors.js";

const GEODESIC_OPTIONS = ["ellipsoid", "tolerance", "maxIterations"];

// How far a given b may be from a (1 - f), as a fraction of a: about 1 m on
// the Earth, so that a b rounded to the metre in a table still passes.
const SEMI_MINOR_AXIS_TOLERANCE = 1.6e-7;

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
 * Refuses anything but a plain object with known keys: an option that is
 * misspelt or put at the wrong level would otherwise be ignored and give a
 * result for another ellipsoid.
 * @param {unknown} options
 * @param {readonly string[]} [extraKeys] keys known besides GeodesicOptions
 */
export function checkOptions(options, extraKeys = []) {
  if (!isPlainObject(options)) {
    throw new ConvertToolsError("INVALID_ARGUMENT", "options must be a plain object.");
  }
  const unknown = Object.keys(options).find(
    (key) => !GEODESIC_OPTIONS.includes(key) && !extraKeys.includes(key),
  );
  if (unknown !== undefined) {
    throw new ConvertToolsError("INVALID_ARGUMENT", `options.${unknown} is not a known option.`);
  }
}

export function readPoint(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ConvertToolsError("INVALID_ARGUMENT", `${name} must be a { latitude, longitude } object.`);
  }

  return validatePoint(
    parseCoordinateNumber(value.latitude, `${name}.latitude`),
    parseCoordinateNumber(value.longitude, `${name}.longitude`),
  );
}

function requireEllipsoid(condition, message) {
  if (!condition) throw new ConvertToolsError("INVALID_ARGUMENT", message);
}

export function readEllipsoid(value) {
  const ellipsoid = value == null ? WGS84 : value;
  const { a, f } = ellipsoid;
  // Number.isFinite is false for anything that is not a number, so null, ""
  // or false cannot pass for the flattening of a sphere.
  requireEllipsoid(
    Number.isFinite(a) && a > 0 && Number.isFinite(f) && f > -1 && f < 1,
    "ellipsoid.a and ellipsoid.f must be finite numbers with a > 0 and -1 < f < 1.",
  );

  const expected = a * (1 - f);
  const b = ellipsoid.b == null ? expected : ellipsoid.b;
  requireEllipsoid(
    Number.isFinite(b) && b > 0,
    "ellipsoid.b must be a finite number greater than zero.",
  );
  requireEllipsoid(
    Math.abs(b - expected) <= a * SEMI_MINOR_AXIS_TOLERANCE,
    "ellipsoid.b does not match a (1 - f).",
  );

  return Object.freeze({
    id: ellipsoid.id == null ? "CUSTOM" : ellipsoid.id,
    a,
    b,
    f,
  });
}
