// Local Cartesian coordinates around an origin on WGS 84: east, north and up
// (ENU), or north, east and down (NED).
//
// Port of GeographicLib 2.7 (LocalCartesian, src/LocalCartesian.cpp, and
// Geocentric::Rotation, src/Geocentric.cpp, https://github.com/geographiclib/
// geographiclib; MIT/X11 licence): the ECEF difference to the origin, turned
// with the rotation matrix of the origin. EPSG calls it geographic/topocentric
// conversion (Guidance Note 7-2, operation method 9837). Changes: a function
// that returns the conversions, and NED.
//
// Copyright (c) Charles Karney (2008-2022) <karney@alum.mit.edu> and licensed
// under the MIT/X11 License. For more information, see
// https://geographiclib.sourceforge.io/

import { sincosd } from "./core/angles.js";
import { isNamedPoint, requireNamedPoint, requireWgs84Ecef } from "./core/arguments.js";
import { WGS84_DERIVED } from "./core/ellipsoid.js";
import { fromGeocentric, toGeocentric } from "./core/geocentric.js";
import { invalidArgument, requireAxes } from "./core/named-axes.js";
import { geodeticFromValues, parseMetres } from "./core/numbers.js";
import { ConvertToolsError } from "../errors.js";

const ENU = ["east", "north", "up"];
const NED = ["north", "east", "down"];
const ECEF = ["x", "y", "z"];

/** The numbers of a { latitude, longitude, height } object. */
function readPoint(point, args) {
  if (!isNamedPoint(point)) {
    throw invalidArgument("The point must be a { latitude, longitude, height } object.");
  }
  requireNamedPoint(point, args, 1);
  if (point.height === undefined) {
    throw invalidArgument("The point needs a height above the ellipsoid in metres; write height: 0 if you mean 0.");
  }
  return geodeticFromValues(point.latitude, point.longitude, point.height);
}

/** The metres of an object with exactly these axes. */
function readMetres(value, axes, foreignAxes = []) {
  if (!isNamedPoint(value)) throw invalidArgument(`The position must be a { ${axes.join(", ")} } object.`);
  requireAxes(value, axes, foreignAxes, "The position");
  return axes.map((axis) => parseMetres(value[axis], axis));
}

function requireFinite(values) {
  if (!values.every(Number.isFinite)) {
    throw new ConvertToolsError("INVALID_NUMBER", "The coordinates are too large.");
  }
}

/**
 * A local frame: metres to the east, north and up (or down) of an origin. The
 * plane of east and north touches the ellipsoid at the origin (at height 0), so
 * the ground falls away below it: by 8 cm at 1 km and by 785 m at 100 km. At a
 * pole, the longitude written for the origin gives the directions.
 *
 * The object is frozen, and its methods do not need it: `points.map(frame.toEnu)`
 * works. `toEnu` and `toNed` take `{ latitude, longitude, height }`, `fromEnu`
 * and `fromNed` return it; the other four work with ECEF coordinates.
 * `ecefToEnu` and `ecefToNed` refuse a `crs` that is not EPSG:4978.
 * @param {import("../types.js").GeodeticPoint} origin `height` is needed here
 *   and in toEnu and toNed; other properties are ignored, except a `crs` that
 *   is not WGS 84
 * @returns {import("../types.js").LocalFrame}
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ARGUMENT,
 *   UNSUPPORTED_CRS, INVALID_NUMBER, LATITUDE_OUT_OF_RANGE,
 *   LONGITUDE_OUT_OF_RANGE; the methods
 *   throw the same
 * @example
 * const frame = createLocalFrame({ latitude: 39.933365, longitude: 32.859742, height: 938.25 });
 * frame.toEnu({ latitude: 40, longitude: 33, height: 1000 });
 * // { east: 11979.0348…, north: 7409.3229…, up: 46.2041… }
 */
export function createLocalFrame(origin) {
  const start = readPoint(origin, arguments);
  const { x: x0, y: y0, z: z0 } = toGeocentric(WGS84_DERIVED, start.latitude, start.longitude, start.height);
  const [sinPhi, cosPhi] = sincosd(start.latitude);
  const [sinLambda, cosLambda] = sincosd(start.longitude);

  // GeographicLib LocalCartesian::IntForward; + 0 turns -0 into 0.
  function turnFromEcef(xValue, yValue, zValue) {
    const x = xValue - x0;
    const y = yValue - y0;
    const z = zValue - z0;
    const east = -sinLambda * x + cosLambda * y + 0;
    const north = -cosLambda * sinPhi * x - sinLambda * sinPhi * y + cosPhi * z + 0;
    const up = cosLambda * cosPhi * x + sinLambda * cosPhi * y + sinPhi * z + 0;
    requireFinite([east, north, up]);
    return { east, north, up };
  }

  // GeographicLib LocalCartesian::IntReverse.
  function turnToEcef(east, north, up) {
    const x = x0 - sinLambda * east - cosLambda * sinPhi * north + cosLambda * cosPhi * up;
    const y = y0 + cosLambda * east - sinLambda * sinPhi * north + sinLambda * cosPhi * up;
    const z = z0 + cosPhi * north + sinPhi * up;
    requireFinite([x, y, z]);
    return { x, y, z };
  }

  // 0 - up and not -up, which would write 0 as -0.
  const nedOf = ({ east, north, up }) => ({ north, east, down: 0 - up });

  const ecefToEnu = (position) => {
    const values = readMetres(position, ECEF);
    requireWgs84Ecef(position);
    return turnFromEcef(...values);
  };
  const enuToEcef = (position) => turnToEcef(...readMetres(position, ENU, ["down"]));
  const nedToEcef = (position) => {
    const [north, east, down] = readMetres(position, NED, ["up"]);
    return turnToEcef(east, north, 0 - down);
  };
  const toEnu = (point) => {
    const { latitude, longitude, height } = readPoint(point, []);
    const { x, y, z } = toGeocentric(WGS84_DERIVED, latitude, longitude, height);
    return turnFromEcef(x, y, z);
  };
  const toGeodetic = ({ x, y, z }) => fromGeocentric(WGS84_DERIVED, x, y, z);

  return Object.freeze({
    origin: Object.freeze(start),
    toEnu,
    fromEnu: (position) => toGeodetic(enuToEcef(position)),
    toNed: (point) => nedOf(toEnu(point)),
    fromNed: (position) => toGeodetic(nedToEcef(position)),
    ecefToEnu,
    enuToEcef,
    ecefToNed: (position) => nedOf(ecefToEnu(position)),
    nedToEcef,
  });
}
