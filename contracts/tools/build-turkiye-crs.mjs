#!/usr/bin/env node
// Writes contracts/turkiye-crs.csv: name, axes, datum, ellipsoid, projection
// parameters and area of use of the TUREF and ED50 codes used in Turkiye.
// Source: the EPSG dataset as `projinfo` (PROJ) prints it. Nothing is taken from
// the library under test; only the list of codes is written down here.
//
// Usage: node contracts/tools/build-turkiye-crs.mjs [--check]
//   --check   write nothing; exit 1 if the file differs from what projinfo says
//   PROJINFO  environment variable: path of projinfo (default: from PATH)
//
// `axes` are the library's field names in EPSG's order: northing first for the
// TM and Gauss-Kruger codes, easting first for UTM. `base` is the geographic CRS
// a projected code is made from. The projection columns are empty for the other
// kinds. Every projection here has latitude of origin 0; the script stops if one
// has not, because the file has no column for it. A comma inside a cell is
// written \u002c. The file was made with PROJ 9.9.0, EPSG dataset v13.102.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const FILE = fileURLToPath(new URL("../turkiye-crs.csv", import.meta.url));
const PROJINFO = process.env.PROJINFO || "projinfo";
const HEADER =
  "code,name,kind,axes,unit,datum,base,semi_major_axis,inverse_flattening," +
  "central_meridian,scale,false_easting,false_northing,west,south,east,north";

const range = (first, last) => Array.from({ length: last - first + 1 }, (_, index) => first + index);
const CODES = [
  ...range(2206, 2212), // ED50 / 3-degree Gauss-Kruger zone 9 to 15
  ...range(2319, 2325), // ED50 / TM27 to TM45
  4230, // ED50
  5250, // TUREF, geocentric
  5251, // TUREF, 3D
  5252, // TUREF
  ...range(5253, 5259), // TUREF / TM27 to TM45
  ...range(5269, 5275), // TUREF / 3-degree Gauss-Kruger zone 9 to 15
  ...range(23035, 23038), // ED50 / UTM zone 35N to 38N
];

const FIELD_OF_AXIS = {
  "Geodetic latitude": "latitude",
  "Geodetic longitude": "longitude",
  "Ellipsoidal height": "height",
  "Geocentric X": "x",
  "Geocentric Y": "y",
  "Geocentric Z": "z",
  Easting: "easting",
  Northing: "northing",
};

function runProjinfo(args) {
  const result = spawnSync(PROJINFO, args, {
    encoding: "utf8",
    env: { ...process.env, PROJ_NETWORK: "OFF" },
  });
  if (result.error) throw new Error(`${PROJINFO}: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`${PROJINFO} ${args.join(" ")}: exit ${result.status}: ${result.stderr.trim()}`);
  }
  return result.stdout;
}

function kindOf(crs, axes) {
  if (crs.type === "ProjectedCRS") return "projected";
  if (crs.type === "GeographicCRS") return axes.length === 3 ? "geographic3D" : "geographic";
  if (crs.type === "GeodeticCRS" && crs.coordinate_system.subtype === "Cartesian") return "geocentric";
  throw new Error(`EPSG:${crs.id.code}: unexpected type ${crs.type}`);
}

/** Central meridian, scale, false easting and false northing. */
function projectionOf(crs) {
  const { method, parameters } = crs.conversion;
  if (method.id.code !== 9807) throw new Error(`EPSG:${crs.id.code}: ${method.name} is not Transverse Mercator`);
  const valueOf = (code, unit) => {
    const parameter = parameters.find(({ id }) => id.code === code);
    if (parameter?.unit !== unit) throw new Error(`EPSG:${crs.id.code}: parameter ${code} is not in ${unit}`);
    return parameter.value;
  };
  if (parameters.length !== 5 || valueOf(8801, "degree") !== 0) {
    throw new Error(`EPSG:${crs.id.code}: latitude of origin is not 0`);
  }
  return [valueOf(8802, "degree"), valueOf(8805, "unity"), valueOf(8806, "metre"), valueOf(8807, "metre")];
}

function readCrs(code) {
  const crs = JSON.parse(runProjinfo([`EPSG:${code}`, "-o", "PROJJSON", "-q"]));
  if (crs.id?.authority !== "EPSG" || crs.id.code !== code) throw new Error(`EPSG:${code}: other CRS returned`);
  const axes = crs.coordinate_system.axis.map(({ name }) => {
    if (!FIELD_OF_AXIS[name]) throw new Error(`EPSG:${code}: unknown axis ${name}`);
    return FIELD_OF_AXIS[name];
  });
  const units = [...new Set(crs.coordinate_system.axis.map(({ unit }) => unit))];
  const datum = (crs.base_crs ?? crs).datum;
  const { semi_major_axis: a, inverse_flattening: inverseFlattening } = datum.ellipsoid;
  if (![a, inverseFlattening].every(Number.isFinite)) throw new Error(`EPSG:${code}: ellipsoid without a and 1/f`);
  const kind = kindOf(crs, axes);
  const base = crs.base_crs ? `EPSG:${crs.base_crs.id.code}` : "";
  // PROJJSON has either one bbox or a list of usages, each with its own.
  const boxes = (crs.usages ?? [crs]).map(({ bbox }) => bbox);
  if (boxes.length !== 1 || !boxes[0]) throw new Error(`EPSG:${code}: not exactly one area of use`);
  const { west_longitude: west, south_latitude: south, east_longitude: east, north_latitude: north } = boxes[0];
  if (![west, south, east, north].every(Number.isFinite)) throw new Error(`EPSG:${code}: area of use is not numeric`);
  return [
    `EPSG:${code}`, crs.name, kind, axes.join(" "), units.join(", "), datum.name, base, a, inverseFlattening,
    ...(kind === "projected" ? projectionOf(crs) : ["", "", "", ""]),
    west, south, east, north,
  ];
}

const cell = (value) => String(value).replace(/,/g, "\\u002c");

try {
  const { values } = parseArgs({ options: { check: { type: "boolean" } } });
  const rows = CODES.map(readCrs);
  const text = [HEADER, ...rows.map((row) => row.map(cell).join(","))].join("\n") + "\n";
  if (!values.check) {
    writeFileSync(FILE, text);
    console.log(`turkiye-crs.csv: ${rows.length} rows`);
  } else if (existsSync(FILE) && readFileSync(FILE, "utf8") === text) {
    console.log(`turkiye-crs.csv: ${rows.length} rows, equal to projinfo`);
  } else {
    throw new Error("turkiye-crs.csv differs from projinfo; run build-turkiye-crs.mjs and look at the diff");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
