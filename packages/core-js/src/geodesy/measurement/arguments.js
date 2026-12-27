// Internal module: argument checks shared by the biaxial geodesic functions.
import { requireOptions } from "../core/arguments.js";
import { WGS84 } from "../core/ellipsoid.js";
import { parseCoordinateNumber, validatePoint } from "../core/numbers.js";
import { ConvertToolsError } from "../../errors.js";

const GEODESIC_OPTIONS = ["ellipsoid", "tolerance", "maxIterations"];

// How far a given b may be from a (1 - f), as a fraction of a: about 1 m on
// the Earth, so that a b rounded to the metre in a table still passes.
const SEMI_MINOR_AXIS_TOLERANCE = 1.6e-7;

/**
 * Refuses unknown options: one that is misspelt or put at the wrong level would
 * otherwise be ignored and give a result for another ellipsoid.
 * @param {unknown} options
 * @param {readonly string[]} [extraKeys] keys known besides GeodesicOptions
 */
export function checkOptions(options, extraKeys = []) {
  requireOptions(options, GEODESIC_OPTIONS.concat(extraKeys));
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
