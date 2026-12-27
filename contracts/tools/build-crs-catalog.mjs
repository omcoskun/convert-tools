#!/usr/bin/env node
// Writes contracts/crs-catalog.csv: name, axes, unit, datum and area of use of
// every CRS code the library accepts.
// Source: the EPSG dataset as `projinfo` (PROJ) prints it. Nothing is taken from
// the library under test; only the list of codes is written down here.
//
// Usage: node contracts/tools/build-crs-catalog.mjs [--check]
//   --check   write nothing; exit 1 if the file differs from what projinfo says
//   PROJINFO  environment variable: path of projinfo (default: from PATH)
//
// A comma inside a cell is written \u002c, as in the other contract files. The
// axes are the library's field names in EPSG's order, separated by a space.
// The file was made with PROJ 9.9.0, EPSG dataset v13.102.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const FILE = fileURLToPath(new URL("../crs-catalog.csv", import.meta.url));
const PROJINFO = process.env.PROJINFO || "projinfo";
const HEADER = "code,name,kind,axes,unit,datum,west,south,east,north";

const zones = (first) => Array.from({ length: 60 }, (_, index) => first + index);
const CODES = [3857, 4326, 4978, 4979, 5041, 5042, ...zones(32601), ...zones(32701)];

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

function readCrs(code) {
  const crs = JSON.parse(runProjinfo([`EPSG:${code}`, "-o", "PROJJSON", "-q"]));
  if (crs.id?.authority !== "EPSG" || crs.id.code !== code) throw new Error(`EPSG:${code}: other CRS returned`);
  const axes = crs.coordinate_system.axis.map(({ name }) => {
    if (!FIELD_OF_AXIS[name]) throw new Error(`EPSG:${code}: unknown axis ${name}`);
    return FIELD_OF_AXIS[name];
  });
  const units = [...new Set(crs.coordinate_system.axis.map(({ unit }) => unit))];
  const base = crs.base_crs ?? crs;
  const datum = (base.datum_ensemble ?? base.datum)?.name;
  // PROJJSON has either one bbox or a list of usages, each with its own.
  const boxes = (crs.usages ?? [crs]).map(({ bbox }) => bbox);
  if (!datum || boxes.length !== 1 || !boxes[0]) throw new Error(`EPSG:${code}: no datum or not exactly one area of use`);
  const { west_longitude: west, south_latitude: south, east_longitude: east, north_latitude: north } = boxes[0];
  if (![west, south, east, north].every(Number.isFinite)) throw new Error(`EPSG:${code}: area of use is not numeric`);
  return [`EPSG:${code}`, crs.name, kindOf(crs, axes), axes.join(" "), units.join(", "), datum, west, south, east, north];
}

const cell = (value) => String(value).replace(/,/g, "\\u002c");

try {
  const { values } = parseArgs({ options: { check: { type: "boolean" } } });
  const rows = CODES.map(readCrs);
  const text = [HEADER, ...rows.map((row) => row.map(cell).join(","))].join("\n") + "\n";
  if (!values.check) {
    writeFileSync(FILE, text);
    console.log(`crs-catalog.csv: ${rows.length} rows`);
  } else if (existsSync(FILE) && readFileSync(FILE, "utf8") === text) {
    console.log(`crs-catalog.csv: ${rows.length} rows, equal to projinfo`);
  } else {
    throw new Error("crs-catalog.csv differs from projinfo; run build-crs-catalog.mjs and look at the diff");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
