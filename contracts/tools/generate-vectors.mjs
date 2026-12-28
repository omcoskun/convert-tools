#!/usr/bin/env node
// Regenerates contracts/test-vectors/*.csv from independent reference
// implementations (not unit-conversions.csv, the two samples of Karney's data
// sets and files added with update-manifest.mjs):
//
//   GeographicLib GeoConvert   UTM/UPS forward and inverse, MGRS, EPSG:326xx/327xx
//   GeographicLib GeodSolve    inverse and direct geodesics (WGS 84 and four
//                              other ellipsoids of revolution)
//   GeographicLib Geod3Solve   inverse and direct geodesics on triaxial
//                              ellipsoids
//   geographiclib-helper.cpp   GeographicLib PolarStereographic (EPSG:5041/5042),
//                              GARS and Georef classes
//   web_mercator.py            EPSG:3857 defining formula in 60-digit arithmetic
//
// This script never imports the code under test. Inputs are produced from a
// fixed seed, so the same tool versions produce byte-identical files.
//
// Usage: node contracts/tools/generate-vectors.mjs
// Env:   GEOGRAPHICLIB_PREFIX (default: parent of the GeoConvert binary's dir)
//        PYTHON (default: python3), CXX (default: c++)

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { readManifest, writeManifest } from "./lib/manifest.mjs";
import { requireToolVersions } from "./lib/tool-versions.mjs";

const TOOLS_DIR = path.dirname(fileURLToPath(import.meta.url));
const VECTOR_DIR = path.resolve(TOOLS_DIR, "..", "test-vectors");
const SEED = 0x5eedc0de;

// ---------------------------------------------------------------- utilities

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = mulberry32(SEED);
const uniform = (min, max) => min + random() * (max - min);
const sphereLatitude = () => (Math.asin(uniform(-1, 1)) * 180) / Math.PI;

// Decimal text with at most `digits` fractional digits and no trailing zeros.
// The same text goes to the reference tool and into the CSV, so every
// implementation parses exactly the same double.
function dec(value, digits = 9) {
  let text = value.toFixed(digits);
  if (text.includes(".")) text = text.replace(/0+$/, "").replace(/\.$/, "");
  if (text === "-0") text = "0";
  return text;
}

function which(command) {
  return execFileSync("/usr/bin/which", [command]).toString().trim();
}

function runTool(command, args, lines) {
  if (lines.length === 0) return [];
  const result = spawnSync(command, args, {
    input: lines.join("\n") + "\n",
    maxBuffer: 1 << 28,
  });
  if (result.error) throw result.error;
  const output = result.stdout.toString().replace(/\n$/, "").split("\n");
  if (output.length !== lines.length) {
    throw new Error(
      `${command} ${args.join(" ")} returned ${output.length} lines for ${lines.length} inputs:\n${result.stderr}`,
    );
  }
  return output;
}

const isError = (line) => line.startsWith("ERROR") || line.trim() === "";

function writeCsv(name, header, rows) {
  const text = [header.join(","), ...rows.map((row) => row.join(","))].join("\n") + "\n";
  for (const row of rows) {
    if (row.length !== header.length) throw new Error(`${name}: bad row ${row}`);
    if (row.some((cell) => String(cell).includes(","))) throw new Error(`${name}: comma in ${row}`);
  }
  writeFileSync(path.join(VECTOR_DIR, name), text);
  return { name, rows: rows.length, sha256: createHash("sha256").update(text).digest("hex") };
}

// UTM grid text "36n" / UPS "n" -> { zone, hemisphere }
function parseZone(token) {
  const match = /^(\d+)?([ns])$/.exec(token);
  if (!match) throw new Error(`Unexpected zone token ${token}`);
  return { zone: match[1] ? Number(match[1]) : 0, hemisphere: match[2].toUpperCase() };
}

// ---------------------------------------------------------- tool discovery

const GEOCONVERT = which("GeoConvert");
const GEODSOLVE = which("GeodSolve");
const GEOD3SOLVE = which("Geod3Solve");
const CARTCONVERT = which("CartConvert");
const PREFIX =
  process.env.GEOGRAPHICLIB_PREFIX ?? path.resolve(path.dirname(realpathSync(GEOCONVERT)), "..");
const PYTHON = process.env.PYTHON ?? "python3";
const CXX = process.env.CXX ?? "c++";
const BUILD_DIR = mkdtempSync(path.join(tmpdir(), "convert-tools-vectors-"));
const HELPER = path.join(BUILD_DIR, "geographiclib-helper");
execFileSync(CXX, [
  "-std=c++17",
  "-O2",
  `-I${path.join(PREFIX, "include")}`,
  path.join(TOOLS_DIR, "geographiclib-helper.cpp"),
  `-L${path.join(PREFIX, "lib")}`,
  "-lGeographicLib",
  "-o",
  HELPER,
]);

requireToolVersions([HELPER]);
const versions = {
  ...requireToolVersions([GEOCONVERT, GEODSOLVE, GEOD3SOLVE, CARTCONVERT]),
  python: execFileSync(PYTHON, ["--version"]).toString().trim(),
  cxx: execFileSync(CXX, ["--version"]).toString().split("\n")[0].trim(),
};

const geoConvert = (args, lines) => runTool(GEOCONVERT, args, lines);
const helper = (args, lines) => runTool(HELPER, args, lines);

const manifest = { seed: `0x${SEED.toString(16)}`, tools: versions, files: [] };
const skipped = {};
const skip = (file, reason, id) => {
  skipped[file] ??= {};
  skipped[file][reason] ??= { count: 0, ids: [] };
  skipped[file][reason].count += 1;
  if (id && !skipped[file][reason].ids.includes(id)) skipped[file][reason].ids.push(id);
};

// ---------------------------------------------------------- shared points

const EPS = 1e-9; // degrees, about 0.1 mm
function utmEdgePoints() {
  const points = [];
  const add = (id, lat, lon) => points.push({ id, lat: dec(lat), lon: dec(lon) });
  for (let boundary = -180; boundary < 180; boundary += 6) {
    for (const lat of [-37.25, 0.5, 49.75]) {
      add(`zone-edge-${boundary}-lat${lat}`, lat, boundary);
      add(`zone-edge-${boundary}-lat${lat}-east`, lat, boundary + EPS);
      if (boundary > -180) add(`zone-edge-${boundary}-lat${lat}-west`, lat, boundary - EPS);
    }
  }
  for (const lat of [0, 45, -45, 83.9, -79.9]) {
    add(`antimeridian-east-lat${lat}`, lat, 180);
    add(`antimeridian-west-lat${lat}`, lat, -180);
    add(`antimeridian-near-east-lat${lat}`, lat, 180 - EPS);
  }
  for (const lat of [56, 56 + EPS, 56 - EPS, 60, 64 - EPS, 64]) {
    for (const lon of [2.5, 3 - EPS, 3, 3 + EPS, 6, 7.5, 9, 12 - EPS, 12]) {
      add(`norway-${dec(lat)}-${dec(lon)}`, lat, lon);
    }
  }
  for (const lat of [72 - EPS, 72, 78, 84 - EPS]) {
    for (const lon of [0 - EPS, 0, 4.5, 9 - EPS, 9, 15, 21 - EPS, 21, 27, 33 - EPS, 33, 37.5, 42 - EPS, 42]) {
      add(`svalbard-${dec(lat)}-${dec(lon)}`, lat, lon);
    }
  }
  for (const lat of [-80, -80 + EPS, -80 - EPS, 84, 84 - EPS, 84 + EPS]) {
    for (const lon of [-180, -177, 0, 3, 45, 179.5, 180]) {
      add(`lat-limit-${dec(lat)}-${dec(lon)}`, lat, lon);
    }
  }
  for (const lat of [90, -90]) {
    for (const lon of [-180, -135, -90, 0, 47, 90, 180]) add(`pole-${lat}-${lon}`, lat, lon);
  }
  for (const lat of [0, EPS, -EPS]) {
    for (const lon of [-177, -3, 0, 3, 33, 179]) add(`equator-${dec(lat)}-${lon}`, lat, lon);
  }
  for (const lat of [84.5, 87, 90 - EPS, -80.5, -85, -90 + EPS]) {
    for (const lon of [-180, -135, -45, 0, 30, 45, 135, 179.999999999]) {
      add(`ups-${dec(lat)}-${dec(lon)}`, lat, lon);
    }
  }
  return points;
}

function randomUtmPoints(count, prefix) {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${String(index).padStart(4, "0")}`,
    lat: dec(uniform(-80, 84)),
    lon: dec(uniform(-180, 180)),
  }));
}

function randomPolarPoints(count, prefix) {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${String(index).padStart(4, "0")}`,
    lat: dec(index % 2 === 0 ? uniform(84, 90) : uniform(-90, -80)),
    lon: dec(uniform(-180, 180)),
  }));
}

// ------------------------------------------------------- UTM/UPS forward

const UTM_TOLERANCE = "1e-8"; // metres; see contracts/README.md

function utmUpsForward() {
  const header = [
    "id", "latitude", "longitude", "zone", "expected_zone", "expected_hemisphere",
    "expected_easting", "expected_northing", "tolerance_metres",
  ];
  const rows = [];
  const standard = [
    ...utmEdgePoints(),
    ...randomUtmPoints(3000, "random"),
    ...randomPolarPoints(600, "random-polar"),
    // Fixed -0 rows, added after every draw so no seeded point moves. The
    // "zz-" prefix keeps them after every existing id, so utmUpsInverse's
    // every-other-row selection of the old rows does not change.
    { id: "zz-zero-negative-latitude", lat: "-0", lon: "0" },
    { id: "zz-zero-negative-longitude", lat: "0", lon: "-0" },
    { id: "zz-zero-negative-both", lat: "-0", lon: "-0" },
  ];
  const output = geoConvert(["-s", "-u", "-p", "9"], standard.map((p) => `${p.lat} ${p.lon}`));
  standard.forEach((point, index) => {
    if (isError(output[index])) throw new Error(`GeoConvert refused ${point.id}: ${output[index]}`);
    const [zoneToken, easting, northing] = output[index].split(/\s+/);
    const { zone, hemisphere } = parseZone(zoneToken);
    rows.push([`std-${point.id}`, point.lat, point.lon, "", zone, hemisphere, easting, northing, UTM_TOLERANCE]);
  });

  // Forced zones: neighbours across zone boundaries and wide offsets from the
  // central meridian, as far as GeographicLib's UTM range allows.
  const forced = [];
  for (let index = 0; index < 1500; index += 1) {
    const zone = 1 + Math.floor(random() * 60);
    const offset = index < 500 ? uniform(-3.5, 3.5) : uniform(-6, 6);
    const centre = zone * 6 - 183;
    let lon = centre + offset;
    if (lon > 180) lon -= 360;
    if (lon < -180) lon += 360;
    forced.push({ id: `forced-${String(index).padStart(4, "0")}`, zone, lat: dec(uniform(-80, 84)), lon: dec(lon) });
  }
  const byZone = new Map();
  for (const point of forced) {
    if (!byZone.has(point.zone)) byZone.set(point.zone, []);
    byZone.get(point.zone).push(point);
  }
  for (const [zone, points] of [...byZone].sort((a, b) => a[0] - b[0])) {
    const lines = geoConvert(["-z", String(zone), "-u", "-p", "9"], points.map((p) => `${p.lat} ${p.lon}`));
    points.forEach((point, index) => {
      if (isError(lines[index])) {
        skip("utm-ups-forward.csv", "GeoConvert outside UTM legal range (forced zone)");
        return;
      }
      const [zoneToken, easting, northing] = lines[index].split(/\s+/);
      const parsed = parseZone(zoneToken);
      rows.push([point.id, point.lat, point.lon, zone, parsed.zone, parsed.hemisphere, easting, northing, UTM_TOLERANCE]);
    });
  }
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  manifest.files.push({
    ...writeCsv("utm-ups-forward.csv", header, rows),
    source: "GeoConvert -s -u -p 9 (standard zones); GeoConvert -z ZONE -u -p 9 (forced zone rows)",
  });
  return rows;
}

// ------------------------------------------------------- UTM/UPS inverse

function utmUpsInverse(forwardRows) {
  const header = [
    "id", "zone", "hemisphere", "easting", "northing",
    "expected_latitude", "expected_longitude", "tolerance_metres",
  ];
  const inputs = forwardRows
    // The fixed -0 forward rows are not part of the inverse request: they are
    // added only to the four files the negative-zero contract names.
    .filter((row) => !row[0].includes("zz-zero-negative"))
    .filter((_, index) => index % 2 === 0)
    .map((row) => ({
      id: `from-${row[0]}`,
      zone: Number(row[4]),
      hemisphere: row[5],
      easting: dec(Number(row[6]), 3),
      northing: dec(Number(row[7]), 3),
    }));
  // Grid extremes that do not come from a geographic point.
  for (const zone of [1, 31, 32, 36, 60]) {
    for (const [easting, northing, hemisphere] of [
      [500000, 0, "N"], [166000, 0, "N"], [834000, 0, "N"],
      [500000, 9300000, "N"], [300000, 9000000, "N"], [700000, 9000000, "N"],
      [500000, 10000000, "S"], [500000, 1200000, "S"], [180000, 1500000, "S"],
      [820000, 9999999.999, "S"], [500000, 0.001, "N"],
    ]) {
      inputs.push({ id: `grid-${zone}${hemisphere}-${easting}-${northing}`, zone, hemisphere, easting: dec(easting, 3), northing: dec(northing, 3) });
    }
  }
  for (const hemisphere of ["N", "S"]) {
    for (const [easting, northing] of [[2000000, 2000000], [1200000, 2000000], [2800000, 2800000], [2000000.001, 1999999.999]]) {
      inputs.push({ id: `grid-ups${hemisphere}-${easting}-${northing}`, zone: 0, hemisphere, easting: dec(easting, 3), northing: dec(northing, 3) });
    }
  }
  const lines = geoConvert(
    ["-g", "-p", "9"],
    inputs.map((p) => `${p.zone === 0 ? "" : p.zone}${p.hemisphere.toLowerCase()} ${p.easting} ${p.northing}`),
  );
  const rows = [];
  inputs.forEach((input, index) => {
    if (isError(lines[index])) {
      skip("utm-ups-inverse.csv", "GeoConvert outside UTM/UPS legal range");
      return;
    }
    const [latitude, longitude] = lines[index].split(/\s+/);
    rows.push([input.id, input.zone, input.hemisphere, input.easting, input.northing, latitude, longitude, UTM_TOLERANCE]);
  });
  manifest.files.push({
    ...writeCsv("utm-ups-inverse.csv", header, rows),
    source: "GeoConvert -g -p 9 with input 'ZONEh EASTING NORTHING'",
  });
}

// ------------------------------------------------------------------ MGRS

function mgrsPoints() {
  const points = [...utmEdgePoints()];
  const add = (id, lat, lon) => points.push({ id, lat: dec(lat), lon: dec(lon) });
  for (let band = -80; band <= 72; band += 8) {
    for (const lon of [-171, -3, 9, 33, 177]) {
      add(`band-${band}-${lon}`, band, lon);
      add(`band-${band}-${lon}-below`, band - EPS, lon);
      add(`band-${band}-${lon}-above`, band + EPS, lon);
    }
  }
  for (const lon of [-171, 33]) add(`band-x-top-${lon}`, 84 - EPS, lon);
  for (const point of randomUtmPoints(800, "random")) points.push(point);
  for (const point of randomPolarPoints(200, "random-polar")) points.push(point);
  return points;
}

// Points 1 mm on either side of 100 km square edges, built from grid
// coordinates with GeoConvert's own inverse.
function mgrsSquareEdgePoints() {
  const grid = [];
  for (const zone of [1, 17, 31, 32, 36, 60]) {
    for (const easting of [200000, 500000, 800000]) {
      for (const northing of [100000, 4400000, 8800000]) {
        // Both coordinates are offset so neither lies exactly on a line.
        for (const [de, dn] of [[-0.001, 0.0005], [0.001, 0.0005], [0.0005, -0.001], [0.0005, 0.001], [-0.001, -0.001]]) {
          for (const hemisphere of ["n", "s"]) {
            grid.push({ id: `square-edge-${zone}${hemisphere}-${dec(easting + de, 4)}-${dec(northing + dn, 4)}`, text: `${zone}${hemisphere} ${dec(easting + de, 4)} ${dec(northing + dn, 4)}` });
          }
        }
      }
    }
  }
  for (const hemisphere of ["n", "s"]) {
    for (const easting of [1900000, 2000000, 2100000]) {
      for (const [de, dn] of [[-0.001, 0.0005], [0.001, 0.0005], [0.0005, -0.001], [0.0005, 0.001]]) {
        grid.push({ id: `square-edge-ups${hemisphere}-${dec(easting + de, 4)}-${dec(2100000 + dn, 4)}`, text: `${hemisphere} ${dec(easting + de, 4)} ${dec(2100000 + dn, 4)}` });
      }
    }
  }
  const lines = geoConvert(["-g", "-p", "9"], grid.map((g) => g.text));
  const points = [];
  grid.forEach((g, index) => {
    if (isError(lines[index])) return;
    const [lat, lon] = lines[index].split(/\s+/);
    points.push({ id: g.id, lat, lon });
  });
  return points;
}

function nearTruncationEdge(value, cell) {
  const remainder = value - Math.floor(value / cell) * cell;
  const distance = Math.min(remainder, cell - remainder);
  return distance > 0 && distance < 1e-6;
}

function mgrsForward() {
  const header = ["id", "latitude", "longitude", "precision", "expected_mgrs"];
  const points = [...mgrsPoints(), ...mgrsSquareEdgePoints()];
  const zeroPoints = [
    { id: "zero-negative-latitude", lat: "-0", lon: "0" },
    { id: "zero-negative-longitude", lat: "0", lon: "-0" },
    { id: "zero-negative-both", lat: "-0", lon: "-0" },
  ];
  const lines = points.map((p) => `${p.lat} ${p.lon}`);
  const grid = geoConvert(["-s", "-u", "-p", "9"], lines);
  const rows = [];
  const codes = new Set();
  for (let precision = 0; precision <= 5; precision += 1) {
    const output = geoConvert(["-m", "-p", String(precision - 5)], lines);
    const zeroOutput = NEGATIVE_ZERO_DIGITS.includes(precision)
      ? geoConvert(["-m", "-p", String(precision - 5)], zeroPoints.map((p) => `${p.lat} ${p.lon}`))
      : [];
    const cell = 10 ** (5 - precision);
    points.forEach((point, index) => {
      if (isError(output[index])) throw new Error(`GeoConvert MGRS refused ${point.id}`);
      const [, easting, northing] = grid[index].split(/\s+/);
      // A point within 1 micrometre of a truncation edge has no robust
      // expected digit at 1 micrometre accuracy; exact hits are kept.
      if (nearTruncationEdge(Number(easting), cell) || nearTruncationEdge(Number(northing), cell)) {
        skip("mgrs-forward.csv", "within 1 micrometre of a truncation edge", point.id);
        return;
      }
      rows.push([`${point.id}-p${precision}`, point.lat, point.lon, precision, output[index]]);
      codes.add(output[index]);
    });
    if (NEGATIVE_ZERO_DIGITS.includes(precision)) {
      zeroPoints.forEach((point, index) => {
        if (isError(zeroOutput[index])) throw new Error(`GeoConvert MGRS refused ${point.id}`);
        rows.push([`${point.id}-p${precision}`, point.lat, point.lon, precision, zeroOutput[index]]);
        codes.add(zeroOutput[index]);
      });
    }
  }
  // Fixed UPS points whose easting is exactly 1,000,000 m: an ordinary
  // 100 km line inside the UPS grid, so MGRS::CheckCoords must not shift it.
  // The full decimal text is kept because rounding it would move the easting.
  const fixedUpsEast = [
    { id: "ups-easting-1000000-a", lat: "-80.09760039806011", lon: "-114.84999999999957" },
    { id: "ups-easting-1000000-b", lat: "-80.38793930697392", lon: "-110.77999999999952" },
    { id: "ups-easting-1000000-c", lat: "-80.53981341251041", lon: "-108.18999999999949" },
  ];
  for (const precision of [2, 5]) {
    const output = geoConvert(
      ["-m", "-p", String(precision - 5)],
      fixedUpsEast.map((point) => `${point.lat} ${point.lon}`),
    );
    fixedUpsEast.forEach((point, index) => {
      if (isError(output[index])) throw new Error(`GeoConvert MGRS refused ${point.id}`);
      rows.push([`${point.id}-p${precision}`, point.lat, point.lon, precision, output[index]]);
    });
  }
  manifest.files.push({
    ...writeCsv("mgrs-forward.csv", header, rows),
    source: "GeoConvert -m -p (PRECISION-5)",
  });
  return [...codes].sort();
}

function randomMgrsCandidates(count) {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const bands = "CDEFGHJKLMNPQRSTUVWX";
  const candidates = [];
  for (let index = 0; index < count; index += 1) {
    const ups = index % 5 === 0;
    const digits = [0, 2, 10][index % 3];
    let numeric = "";
    for (let d = 0; d < digits; d += 1) numeric += Math.floor(random() * 10);
    const pick = (alphabet) => alphabet[Math.floor(random() * alphabet.length)];
    const code = ups
      ? `${pick("ABYZ")}${pick(letters)}${pick(letters)}${numeric}`
      : `${1 + Math.floor(random() * 60)}${pick(bands)}${pick(letters)}${pick(letters.slice(0, 20))}${numeric}`;
    candidates.push(code);
  }
  return candidates;
}

function mgrsReverse(validCodes) {
  const header = [
    "id", "mgrs", "valid", "expected_zone", "expected_hemisphere", "expected_easting",
    "expected_northing", "expected_latitude", "expected_longitude", "tolerance_metres",
  ];
  const codes = [
    ...validCodes.filter((_, index) => index % 3 === 0),
    ...randomMgrsCandidates(1500),
    "36SVK8801520370", "38SLC3918701405", "31UDQ4825111932", "32VKP", "ZAH", "BAN", "YZG", "AZM",
  ];
  const unique = [...new Set(codes)];
  const utm = geoConvert(["-u", "-p", "9"], unique);
  const geo = geoConvert(["-g", "-p", "9"], unique);
  const rows = unique.map((code, index) => {
    const id = `mgrs-${code}`;
    if (isError(utm[index]) || isError(geo[index])) {
      if (isError(utm[index]) !== isError(geo[index])) throw new Error(`Inconsistent GeoConvert verdict for ${code}`);
      return [id, code, 0, "", "", "", "", "", "", ""];
    }
    const [zoneToken, easting, northing] = utm[index].split(/\s+/);
    const { zone, hemisphere } = parseZone(zoneToken);
    const [latitude, longitude] = geo[index].split(/\s+/);
    return [id, code, 1, zone, hemisphere, easting, northing, latitude, longitude, UTM_TOLERANCE];
  });
  manifest.files.push({
    ...writeCsv("mgrs-reverse.csv", header, rows),
    source: "GeoConvert -u -p 9 and GeoConvert -g -p 9 with MGRS input (cell centre); valid=0 where GeoConvert reports ERROR",
  });
}

// UTM/UPS text given straight to GeoConvert keeps its own easting, northing
// and zone for MGRS (GeoCoords stores the grid coordinates and MGRS::Forward
// is called with them). Whole metres, and whole multiples of a coarser cell,
// lie exactly on a truncation edge, where a detour through latitude and
// longitude loses the last digit or the square letter. The inputs are derived
// from the forward rows, so no seeded point moves.
function mgrsFromGrid(forwardRows) {
  const header = ["id", "zone", "hemisphere", "easting", "northing", "precision", "expected_mgrs"];
  const inputs = forwardRows
    .filter((row) => row[0].startsWith("std-random-"))
    .map((row, index) => {
      const name = row[0].slice("std-".length);
      const grid = { zone: Number(row[4]), hemisphere: row[5] };
      const easting = Number(row[6]);
      const northing = Number(row[7]);
      if (index % 3 === 0) {
        return {
          ...grid, id: `metre-${name}`, precision: 5,
          easting: dec(Math.round(easting), 0), northing: dec(Math.round(northing), 0),
        };
      }
      if (index % 3 === 1) {
        const precision = Math.floor(index / 3) % 5;
        const cell = 10 ** (5 - precision);
        return {
          ...grid, id: `cell-${name}`, precision,
          easting: dec(Math.round(easting / cell) * cell, 0),
          northing: dec(Math.round(northing / cell) * cell, 0),
        };
      }
      return {
        ...grid, id: `millimetre-${name}`, precision: 5,
        easting: dec(easting, 3), northing: dec(northing, 3),
      };
    });
  const rows = [];
  for (let precision = 0; precision <= 5; precision += 1) {
    const group = inputs.filter((input) => input.precision === precision);
    const output = geoConvert(
      ["-m", "-p", String(precision - 5)],
      group.map((p) => `${p.zone === 0 ? "" : p.zone}${p.hemisphere.toLowerCase()} ${p.easting} ${p.northing}`),
    );
    group.forEach((input, index) => {
      if (isError(output[index])) {
        skip("mgrs-from-grid.csv", "GeoConvert outside the MGRS range");
        return;
      }
      rows.push([
        `${input.id}-p${precision}`, input.zone, input.hemisphere,
        input.easting, input.northing, precision, output[index],
      ]);
    });
  }
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  manifest.files.push({
    ...writeCsv("mgrs-from-grid.csv", header, rows),
    source: "GeoConvert -m -p (PRECISION-5) with input 'ZONEh EASTING NORTHING'",
  });
}

// Every 100 km square: each column and row letter the lettering scheme allows,
// in every zone and band. GeographicLib accepts a UTM square only if it can lie
// in its band, with exceptions at rows 70, 71, 79 and 80 that random codes
// rarely meet. A row is one band: how many of its squares GeoConvert accepts,
// and the SHA-256 of one line per accepted square, "CODE ZONE HEMISPHERE
// EASTING NORTHING" + newline with the centre in metres, in the order zone,
// column, row. The columns field lists the letters of zones 1, 2 and 3 (they
// repeat every three zones); UPS has a single set and no zone.
function mgrsSquares() {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const utm = [..."CDEFGHJKLMNPQRSTUVWX"].map((band) => ({
    band, zones: 60, columns: ["ABCDEFGH", "JKLMNPQR", "STUVWXYZ"], rows: "ABCDEFGHJKLMNPQRSTUV",
  }));
  const ups = [
    { band: "A", zones: 0, columns: ["JKLPQRSTUXYZ"], rows: letters },
    { band: "B", zones: 0, columns: ["ABCFGHJKLPQR"], rows: letters },
    { band: "Y", zones: 0, columns: ["RSTUXYZ"], rows: "ABCDEFGHJKLMNP" },
    { band: "Z", zones: 0, columns: ["ABCFGHJ"], rows: "ABCDEFGHJKLMNP" },
  ];
  const squares = (columnSets, rows, band, zones) => {
    const codes = [];
    for (let zone = Math.min(1, zones); zone <= zones; zone += 1) {
      const prefix = zone === 0 ? "" : String(zone).padStart(2, "0");
      for (const column of columnSets[zone === 0 ? 0 : (zone - 1) % 3]) {
        for (const row of rows) codes.push(`${prefix}${band}${column}${row}`);
      }
    }
    return codes;
  };
  const rows = [...ups.slice(0, 2), ...utm, ...ups.slice(2)].map(({ band, zones, columns, rows: rowLetters }) => {
    const codes = squares(columns, rowLetters, band, zones);
    const accepted = geoConvert(["-u", "-p", "0"], codes).flatMap((line, index) => {
      if (isError(line)) return [];
      const [zoneToken, easting, northing] = line.split(/\s+/);
      const { zone, hemisphere } = parseZone(zoneToken);
      return [`${codes[index]} ${zone} ${hemisphere} ${easting} ${northing}\n`];
    });
    const digest = createHash("sha256").update(accepted.join("")).digest("hex");
    return [band, zones, columns.join("|"), rowLetters, codes.length, accepted.length, digest];
  });
  // The letters left out of the UPS sets are refused altogether.
  for (const { band, columns, rows: rowLetters } of ups) {
    const others = squares([letters], letters, band, 0)
      .filter((code) => !columns[0].includes(code[1]) || !rowLetters.includes(code[2]));
    if (!geoConvert(["-u", "-p", "0"], others).every(isError)) throw new Error(`UPS band ${band}: other letters accepted`);
  }
  manifest.files.push({
    ...writeCsv("mgrs-squares.csv", ["band", "zones", "columns", "rows", "candidates", "accepted", "accepted_sha256"], rows),
    source: "GeoConvert -u -p 0 for every 100 km square; accepted_sha256 is over the lines 'CODE ZONE HEMISPHERE EASTING NORTHING'",
  });
}

// ------------------------------------------------------------------- CRS

function crsVectors() {
  const header = [
    "id", "operation", "latitude", "longitude", "target_crs", "expected_zone",
    "expected_hemisphere", "expected_x", "expected_y", "output_tolerance",
    "roundtrip_tolerance_metres",
  ];
  const rows = [];
  const mercatorLimit = 85.0511287798066;
  const mercator = [
    { id: "mercator-origin", lat: "0", lon: "0" },
    { id: "mercator-ankara", lat: "39.933365", lon: "32.859742" },
    { id: "mercator-northeast-limit", lat: dec(mercatorLimit, 13), lon: "180" },
    { id: "mercator-southwest-limit", lat: dec(-mercatorLimit, 13), lon: "-180" },
    ...Array.from({ length: 500 }, (_, index) => ({
      id: `mercator-${String(index).padStart(4, "0")}`,
      lat: dec(uniform(-mercatorLimit, mercatorLimit)),
      lon: dec(uniform(-180, 180)),
    })),
  ];
  runTool(PYTHON, [path.join(TOOLS_DIR, "web_mercator.py")], mercator.map((p) => `${p.lat} ${p.lon}`)).forEach(
    (line, index) => {
      const [x, y] = line.split(/\s+/);
      const point = mercator[index];
      rows.push([`crs-${point.id}`, "CRS", point.lat, point.lon, "EPSG:3857", "", "", x, y, UTM_TOLERANCE, UTM_TOLERANCE]);
    },
  );

  for (let index = 0; index < 400; index += 1) {
    const zone = 1 + Math.floor(random() * 60);
    const north = index % 2 === 0;
    const lat = north ? uniform(0, 84) : uniform(-80, 0);
    let lon = zone * 6 - 183 + uniform(-3.5, 3.5);
    if (lon > 180) lon -= 360;
    if (lon < -180) lon += 360;
    const point = { lat: dec(lat), lon: dec(lon) };
    const [line] = geoConvert(["-z", `${zone}${north ? "n" : "s"}`, "-u", "-p", "9"], [`${point.lat} ${point.lon}`]);
    if (isError(line)) {
      skip("coordinate-projections.csv", "GeoConvert outside UTM legal range");
      continue;
    }
    const [, x, y] = line.split(/\s+/);
    const code = `EPSG:${(north ? 32600 : 32700) + zone}`;
    rows.push([`crs-utm-${String(index).padStart(4, "0")}`, "CRS", point.lat, point.lon, code, "", "", x, y, UTM_TOLERANCE, UTM_TOLERANCE]);
  }
  // Equator in both hemisphere CRSs: the southern CRS keeps its 10 000 km
  // false northing even though latitude 0 is not south.
  for (const zone of [1, 31, 35, 60]) {
    for (const offset of [-3.5, 0, 2.25]) {
      for (const north of [true, false]) {
        let lon = zone * 6 - 183 + offset;
        if (lon > 180) lon -= 360;
        if (lon < -180) lon += 360;
        const point = { lat: 0, lon: dec(lon) };
        const [line] = geoConvert(["-z", `${zone}${north ? "n" : "s"}`, "-u", "-p", "9"], [`${point.lat} ${point.lon}`]);
        if (isError(line)) throw new Error(`GeoConvert refused equator point ${zone} ${point.lon}`);
        const [, x, y] = line.split(/\s+/);
        const code = `EPSG:${(north ? 32600 : 32700) + zone}`;
        rows.push([`crs-utm-equator-${zone}${north ? "n" : "s"}-${offset}`, "CRS", point.lat, point.lon, code, "", "", x, y, UTM_TOLERANCE, UTM_TOLERANCE]);
      }
    }
  }

  const polar = [];
  for (let index = 0; index < 400; index += 1) {
    const north = index % 2 === 0;
    polar.push({ north, lat: dec(north ? uniform(60, 90) : uniform(-90, -60)), lon: dec(uniform(-180, 180)) });
  }
  for (const north of [true, false]) {
    for (const lat of [60, 70, 83.5, 89.999999999, 90]) {
      for (const lon of [-180, 0, 90]) polar.push({ north, lat: dec(north ? lat : -lat), lon: dec(lon) });
    }
  }
  helper(["ups-forward"], polar.map((p) => `${p.north ? 1 : 0} ${p.lat} ${p.lon}`)).forEach((line, index) => {
    if (isError(line)) throw new Error(`PolarStereographic refused ${JSON.stringify(polar[index])}`);
    const [x, y] = line.split(/\s+/);
    const point = polar[index];
    rows.push([`crs-ups-${String(index).padStart(4, "0")}`, "CRS", point.lat, point.lon, point.north ? "EPSG:5041" : "EPSG:5042", "", "", x, y, UTM_TOLERANCE, UTM_TOLERANCE]);
  });

  manifest.files.push({
    ...writeCsv("coordinate-projections.csv", header, rows),
    source: "EPSG:3857 web_mercator.py; EPSG:326xx/327xx GeoConvert -z ZONEh -u -p 9; EPSG:5041/5042 GeographicLib PolarStereographic::UPS() via geographiclib-helper",
  });
}

// --------------------------------------------------------------- geodesics

const GEODESIC_HEADER = [
  "id", "startLatitude", "startLongitude", "endLatitude", "endLongitude",
  "distanceMetres", "initialBearingDegrees", "finalBearingDegrees", "toleranceMetres",
  "reducedLengthMetres", "arcDegrees", "geodesicScale12", "geodesicScale21", "areaSquareMetres",
];

// Azimuths are left empty where more than one shortest geodesic exists:
// coincident points, a pole, exact antipodes, and two equatorial points
// whose shortest path leaves the equator (it then has an equally short
// mirror image across the equator). The geodesic scales and the area belong
// to one particular route, so they are left empty on the same rows; the arc
// length and the reduced length are the same for every such route and are
// kept. See contracts/README.md.
function routeUndefined(pair, s12, azi1) {
  const lat1 = Number(pair.lat1);
  const lat2 = Number(pair.lat2);
  const dlon = Math.abs(((Number(pair.lon2) - Number(pair.lon1) + 540) % 360) - 180);
  return (
    Number(s12) === 0 ||
    Math.abs(lat1) === 90 ||
    Math.abs(lat2) === 90 ||
    (lat1 === -lat2 && dlon === 180) ||
    (lat1 === 0 && lat2 === 0 && Math.abs(Number(azi1)) !== 90)
  );
}
// Metres; see contracts/README.md. The largest errors measured: distance 7.5 nm,
// azimuth as an offset of the end point 9.2 nm, position 7.0 nm.
const GEODESIC_TOLERANCE = "1.5e-8";

function geodesicInverse() {
  const pairs = [];
  const add = (id, lat1, lon1, lat2, lon2) =>
    pairs.push({ id, lat1: dec(lat1, 12), lon1: dec(lon1, 12), lat2: dec(lat2, 12), lon2: dec(lon2, 12) });
  add("equator-one-degree", 0, 0, 0, 1);
  add("equator-one-nanodegree", 0, 0, 0, 1e-9);
  add("meridian-one-degree", 0, 0, 1, 0);
  add("equator-to-north-pole", 0, 0, 90, 0);
  add("latitude-scale-60n", 60, 0, 60, 1);
  add("vertex-branch-east", 0.317670906795, 0, -0.317670906795, 179.3965033097329);
  add("vertex-branch-west", 0.317670906795, 0, -0.317670906795, -179.3965033097329);
  add("antimeridian", 10, 179.9, 10, -179.9);
  add("wellington-salamanca", -41.32, 174.81, 40.96, -5.5);
  add("exact-antipodes", 0, 0, 0, 180);
  add("pole-to-pole", 90, 0, -90, 180);
  add("same-north-pole-arbitrary-longitude", 90, -135, 90, 77);
  add("opposite-poles-arbitrary-longitude", 90, 10, -90, 80);
  add("near-north-pole", 89.9, 0, 89.9, 90);
  add("ankara-istanbul", 39.933365, 32.859742, 41.008238, 28.978359);
  add("near-antipodes", 0, 0, 0.5, 179.7);
  add("coincident", 39.933365, 32.859742, 39.933365, 32.859742);
  for (const dlon of [90, 170, 179, 179.4, 179.5, 179.9, 179.99]) add(`equatorial-${dlon}`, 0, 0, 0, dlon);
  for (const lat of [-89, -45, 0, 45, 89]) add(`meridional-over-pole-${lat}`, lat, 10, 30, -170);
  for (const metres of [1e-3, 1e-2, 1, 1000]) {
    const degrees = metres / 111000;
    add(`short-${metres}m`, 39.933365, 32.859742, 39.933365 + degrees, 32.859742 + degrees);
  }
  for (let index = 0; index < 1500; index += 1) {
    add(`random-${String(index).padStart(4, "0")}`, sphereLatitude(), uniform(-180, 180), sphereLatitude(), uniform(-180, 180));
  }
  for (let index = 0; index < 500; index += 1) {
    const lat = sphereLatitude();
    const lon = uniform(-180, 180);
    const scale = 10 ** uniform(-7, -2);
    add(`short-${String(index).padStart(4, "0")}`, lat, lon, Math.max(-90, Math.min(90, lat + uniform(-1, 1) * scale)), lon + uniform(-1, 1) * scale);
  }
  for (let index = 0; index < 500; index += 1) {
    const lat = uniform(-60, 60);
    const lon = uniform(-180, 180);
    let lon2 = lon + 180 + uniform(-1, 1);
    if (lon2 > 180) lon2 -= 360;
    add(`near-antipodal-${String(index).padStart(4, "0")}`, lat, lon, -lat + uniform(-1, 1), lon2);
  }
  // -f: lat1 lon1 azi1 lat2 lon2 azi2 s12 a12 m12 M12 M21 S12
  const output = runTool(GEODSOLVE, ["-i", "-f", "-p", "9"], pairs.map((p) => `${p.lat1} ${p.lon1} ${p.lat2} ${p.lon2}`));
  const rows = pairs.map((pair, index) => {
    const fields = output[index].split(/\s+/);
    const [azi1, azi2, s12, a12, m12, M12, M21, S12] = [
      fields[2], fields[5], fields[6], fields[7], fields[8], fields[9], fields[10], fields[11],
    ];
    const undefinedRoute = routeUndefined(pair, s12, azi1);
    const routeValue = (value) => (undefinedRoute ? "" : value);
    return [
      pair.id, pair.lat1, pair.lon1, pair.lat2, pair.lon2, s12,
      routeValue(azi1), routeValue(azi2), GEODESIC_TOLERANCE, m12,
      a12, routeValue(M12), routeValue(M21), routeValue(S12),
    ];
  });
  manifest.files.push({
    ...writeCsv("geodesic-wgs84.csv", GEODESIC_HEADER, rows),
    source: "GeodSolve -i -f -p 9 (azi1, azi2, s12, a12, m12, M12, M21, S12)",
  });
}

const DIRECT_HEADER = [
  "id", "startLatitude", "startLongitude", "initialBearingDegrees", "distanceMetres",
  "expectedLatitude", "expectedLongitude", "expectedFinalBearingDegrees", "toleranceMetres",
  "expectedArcDegrees", "expectedReducedLengthMetres", "expectedGeodesicScale12",
  "expectedGeodesicScale21", "expectedAreaSquareMetres",
];

function geodesicDirect() {
  const header = DIRECT_HEADER;
  const inputs = [];
  const add = (id, lat, lon, azi, s) => inputs.push({ id, lat: dec(lat, 12), lon: dec(lon, 12), azi: dec(azi, 12), s: dec(s, 6) });
  add("equator-east", 0, 0, 90, 1000000);
  add("meridian-over-pole", 80, 0, 0, 3000000);
  add("half-meridian", 0, 0, 0, 20003931.458625);
  add("zero-distance", 39.933365, 32.859742, 45, 0);
  add("across-antimeridian", 10, 179.9, 90, 50000);
  for (let index = 0; index < 1000; index += 1) {
    add(`random-${String(index).padStart(4, "0")}`, sphereLatitude(), uniform(-180, 180), uniform(0, 360), uniform(0, 19900000));
  }
  // -f: lat1 lon1 azi1 lat2 lon2 azi2 s12 a12 m12 M12 M21 S12
  const output = runTool(GEODSOLVE, ["-f", "-p", "9"], inputs.map((p) => `${p.lat} ${p.lon} ${p.azi} ${p.s}`));
  const rows = inputs.map((input, index) => {
    const fields = output[index].split(/\s+/);
    return [
      input.id, input.lat, input.lon, input.azi, input.s,
      fields[3], fields[4], fields[5], GEODESIC_TOLERANCE,
      fields[7], fields[8], fields[9], fields[10], fields[11],
    ];
  });
  manifest.files.push({
    ...writeCsv("geodesic-direct.csv", header, rows),
    source: "GeodSolve -f -p 9 (lat2, lon2, azi2, a12, m12, M12, M21, S12)",
  });
}

// Geodesics on more ellipsoids of revolution: a sphere, three oblate ones
// flatter than the Earth and two prolate ones (b > a). Nearly equatorial
// lines on a prolate ellipsoid exercise the bracketing of the inverse
// solver's Newton iteration. The inputs come from a
// separate generator so that the shared random stream, and with it every
// other file, stays exactly as it was.
const OTHER_ELLIPSOIDS = [
  { id: "SPHERE", a: "6371000", f: "0" },
  { id: "OBLATE-1/150", a: "6378137", f: "0.006666666666666667" },
  { id: "OBLATE-1/50", a: "6378137", f: "0.02" },
  { id: "PROLATE-1/150", a: "6378137", f: "-0.006666666666666667" },
  { id: "PROLATE-1/50", a: "6378137", f: "-0.02" },
  // Up to |f| = 0.01 the direct problem has no Newton step after the series,
  // so this is where a wrong series coefficient moves the end point most.
  { id: "OBLATE-0.0099", a: "6378137", f: "0.0099", directOnly: true },
];
const ELLIPSOID_SEED = 0xe111b5e;

function ellipsoidInputs() {
  const next = mulberry32(ELLIPSOID_SEED);
  const u = (min, max) => min + next() * (max - min);
  const lat = () => (Math.asin(u(-1, 1)) * 180) / Math.PI;
  const lon = (value) => (((value + 180) % 360) + 360) % 360 - 180;
  const pairs = [];
  const add = (id, lat1, lon1, lat2, lon2) =>
    pairs.push({ id, lat1: dec(lat1, 12), lon1: dec(lon(lon1), 12), lat2: dec(lat2, 12), lon2: dec(lon(lon2), 12) });
  add("exact-antipodes", 30, 0, -30, 180);
  add("exact-antipodes-south", -30, 0, 30, 180);
  add("pole-to-pole", 90, 0, -90, 0);
  add("coincident", 12.5, 45, 12.5, 45);
  add("equatorial-170", 0, 0, 0, 170);
  for (let index = 0; index < 150; index += 1) {
    add(`random-${String(index).padStart(3, "0")}`, lat(), u(-180, 180), lat(), u(-180, 180));
  }
  for (let index = 0; index < 100; index += 1) {
    const lat1 = u(-80, 80);
    const lon1 = u(-180, 180);
    add(`near-antipodal-${String(index).padStart(3, "0")}`, lat1, lon1, -lat1 + u(-1, 1) * 10 ** u(-4, 0), lon1 + 180 - 10 ** u(-4, 0.3));
  }
  for (let index = 0; index < 25; index += 1) {
    const lat1 = lat();
    const lon1 = u(-180, 180);
    const scale = 10 ** u(-7, -1);
    add(`short-${String(index).padStart(3, "0")}`, lat1, lon1, Math.max(-90, Math.min(90, lat1 + u(-1, 1) * scale)), lon1 + u(-1, 1) * scale);
  }
  for (let index = 0; index < 100; index += 1) {
    add(`near-equatorial-${String(index).padStart(3, "0")}`, u(-1, 1) * 1e-6, u(-180, 180), u(-1, 1) * 1e-6, u(-180, 180));
  }
  for (let index = 0; index < 20; index += 1) {
    const lon1 = u(-180, 180);
    add(`meridional-${String(index).padStart(3, "0")}`, lat(), lon1, lat(), lon1 + (next() < 0.5 ? 0 : 180));
  }
  const directs = [];
  for (let index = 0; index < 150; index += 1) {
    directs.push({
      id: `random-${String(index).padStart(3, "0")}`,
      lat: dec(lat(), 12), lon: dec(u(-180, 180), 12), azi: dec(u(0, 360), 12), s: dec(u(0, 2.5e7), 6),
    });
  }
  directs.push({ id: "over-north-pole", lat: "30", lon: "0", azi: "0", s: "12000000" });
  directs.push({ id: "zero-distance", lat: "-12.5", lon: "45", azi: "30", s: "0" });
  return { pairs, directs };
}

function geodesicEllipsoids() {
  const { pairs, directs } = ellipsoidInputs();
  const inverseRows = [];
  const directRows = [];
  for (const ellipsoid of OTHER_ELLIPSOIDS) {
    const shape = ["-e", ellipsoid.a, ellipsoid.f];
    const inverses = ellipsoid.directOnly ? [] : pairs;
    const output = runTool(GEODSOLVE, ["-i", "-f", "-p", "9", ...shape], inverses.map((p) => `${p.lat1} ${p.lon1} ${p.lat2} ${p.lon2}`));
    inverses.forEach((pair, index) => {
      const fields = output[index].split(/\s+/);
      const undefinedRoute = routeUndefined(pair, fields[6], fields[2]);
      const routeValue = (value) => (undefinedRoute ? "" : value);
      inverseRows.push([
        `${ellipsoid.id}-${pair.id}`, ellipsoid.id, ellipsoid.a, ellipsoid.f,
        pair.lat1, pair.lon1, pair.lat2, pair.lon2, fields[6],
        routeValue(fields[2]), routeValue(fields[5]), GEODESIC_TOLERANCE, fields[8],
        fields[7], routeValue(fields[9]), routeValue(fields[10]), routeValue(fields[11]),
      ]);
    });
    const directOutput = runTool(GEODSOLVE, ["-f", "-p", "9", ...shape], directs.map((p) => `${p.lat} ${p.lon} ${p.azi} ${p.s}`));
    directs.forEach((input, index) => {
      const fields = directOutput[index].split(/\s+/);
      directRows.push([
        `${ellipsoid.id}-${input.id}`, ellipsoid.id, ellipsoid.a, ellipsoid.f,
        input.lat, input.lon, input.azi, input.s,
        fields[3], fields[4], fields[5], GEODESIC_TOLERANCE,
        fields[7], fields[8], fields[9], fields[10], fields[11],
      ]);
    });
  }
  const shapeColumns = ["ellipsoid", "a", "f"];
  manifest.files.push({
    ...writeCsv(
      "geodesic-ellipsoids.csv",
      [GEODESIC_HEADER[0], ...shapeColumns, ...GEODESIC_HEADER.slice(1)],
      inverseRows,
    ),
    source: "GeodSolve -i -f -p 9 -e a f (sphere, f = 1/150, f = 1/50, f = -1/150, f = -1/50)",
  });
  manifest.files.push({
    ...writeCsv(
      "geodesic-direct-ellipsoids.csv",
      [DIRECT_HEADER[0], ...shapeColumns, ...DIRECT_HEADER.slice(1)],
      directRows,
    ),
    source: "GeodSolve -f -p 9 -e a f (sphere, f = 1/150, f = 1/50, f = -1/150, f = -1/50, f = 0.0099)",
  });
}

// geodtest-sample.csv is a checked-in sample of Karney's GeodTest.dat, which
// is not distributed with this repository (DOI 10.5281/zenodo.32156,
// CC0-1.0). It is not regenerated here, but its manifest entry is recorded so
// that running this script does not drop the file from manifest.json. Update
// the recorded hash if the checked-in sample is ever regenerated.
function geodtestSample() {
  manifest.files.push({
    name: "geodtest-sample.csv",
    rows: 1000,
    sha256: "70668bb1889e94de241970da1e72272e50b4c18f14cded81ae10079c18db7830",
    source: "Karney's GeodTest.dat, DOI 10.5281/zenodo.32156, CC0-1.0, MD5 3461c4dc2500a8bad9394cd530b13dbe",
    selection: "awk 'BEGIN{print \"id,lat1,lon1,azi1,lat2,lon2,azi2,s12,a12,m12,S12\"} (NR-1)%500==0 {printf \"geodtest-%06d,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s\\n\", NR-1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10}' GeodTest.dat",
  });
}

// ----------------------------------------------------------- GARS, GEOREF

function angularPoints(count) {
  const points = [];
  const add = (id, lat, lon) => points.push({ id, lat: dec(lat), lon: dec(lon) });
  for (const lat of [-90, -89.75, 0, 45 + 1 / 12, 89.75, 90]) {
    for (const lon of [-180, -179.5, 0, 106.706797, 179.5, 180 - EPS, 180]) add(`edge-${dec(lat)}-${dec(lon)}`, lat, lon);
  }
  add("hue", 10.775276, 106.706797);
  add("ankara", 39.933365, 32.859742);
  for (let index = 0; index < count; index += 1) add(`random-${String(index).padStart(4, "0")}`, uniform(-90, 90), uniform(-180, 180));
  // Cell boundaries: whole minutes (GARS 5' and 15', GEOREF 1' and 10') and
  // 0.1', 0.01', 0.001' (GEOREF precision 3-5), on the line and 1e-13° /
  // 1e-12° (about 0.01 mm / 0.1 mm) either side, in all four quadrants.
  for (const minutes of [0.001, 0.01, 0.1, 1, 5, 10, 15, 30, 59]) {
    for (const offset of [-1e-12, -1e-13, 0, 1e-13, 1e-12]) {
      for (const [latSign, lonSign] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const lat = latSign * (39 + minutes / 60) + offset;
        const lon = lonSign * (32 + minutes / 60) + offset;
        points.push({
          id: `cell-${minutes}m-${offset}-${latSign > 0 ? "n" : "s"}${lonSign > 0 ? "e" : "w"}`,
          lat: dec(lat, 15),
          lon: dec(lon, 15),
        });
      }
    }
  }
  return points;
}

function garsVectors() {
  const header = ["id", "latitude", "longitude", "precision", "expected_code", "expected_center_latitude", "expected_center_longitude"];
  const points = angularPoints(800);
  const rows = [];
  for (const precision of [0, 1, 2]) {
    const codes = helper(["gars-forward", String(precision)], points.map((p) => `${p.lat} ${p.lon}`));
    const centres = helper(["gars-reverse"], codes);
    points.forEach((point, index) => {
      if (isError(codes[index]) || isError(centres[index])) throw new Error(`GARS refused ${point.id}`);
      const [lat, lon] = centres[index].split(/\s+/);
      rows.push([`${point.id}-p${precision}`, point.lat, point.lon, precision, codes[index], lat, lon]);
    });
  }
  manifest.files.push({
    ...writeCsv("gars.csv", header, rows),
    source: "GeographicLib GARS::Forward(lat, lon, PRECISION) and GARS::Reverse(centerp=true) via geographiclib-helper",
  });
}

function georefVectors() {
  const header = ["id", "latitude", "longitude", "precision", "expected_code", "expected_center_latitude", "expected_center_longitude"];
  const points = angularPoints(500);
  const rows = [];
  // GeographicLib precision p >= 2 means p digits per axis, the same as this
  // library. Precision 1 (10-minute cells) has no GeographicLib equivalent.
  for (const precision of [0, 2, 3, 4, 5]) {
    const codes = helper(["georef-forward", String(precision)], points.map((p) => `${p.lat} ${p.lon}`));
    points.forEach((point, index) => {
      if (isError(codes[index])) {
        skip("georef.csv", "GeographicLib Georef::Forward returns an empty code for longitude +180", point.id);
        codes[index] = "";
      }
    });
    const valid = points.map((point, index) => ({ point, code: codes[index] })).filter((entry) => entry.code);
    const centres = helper(["georef-reverse"], valid.map((entry) => entry.code));
    valid.forEach(({ point, code }, index) => {
      const [lat, lon] = centres[index].split(/\s+/);
      rows.push([`${point.id}-p${precision}`, point.lat, point.lon, precision, code, lat, lon]);
    });
  }
  manifest.files.push({
    ...writeCsv("georef.csv", header, rows),
    source: "GeographicLib Georef::Forward(lat, lon, PRECISION) and Georef::Reverse(centerp=true) via geographiclib-helper",
  });
}

// ------------------------------------------------------- display formats

// DMS and DDM text as the position tool shows it, at every digit count it
// offers (0 to 9), against GeographicLib DMS::Encode. The draws use a
// generator of their own, so adding this file left the others byte-identical.
// Edge cases: values a fraction of the last digit short of a carry into the
// next minute and degree (to 90° and 180° too), values beside a half unit of
// the last digit, the poles, the antimeridian and tiny negative angles. The
// fixed -0 rows are added after the draws (see negativeZeroAngles), so no
// seeded random draw moves; DMS::Encode keeps -0 and writes S or W.
const DISPLAY_DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const NEGATIVE_ZERO_DIGITS = [0, 1, 2, 4];

// Fixed -0 rows for latitude and longitude at the digit counts the task
// requires. They are kept out of displayFormatAngles() so that adding them
// cannot shift any random draw.
function negativeZeroAngles() {
  const angles = [];
  for (const format of ["dms", "ddm"]) {
    for (const digits of NEGATIVE_ZERO_DIGITS) {
      for (const axis of ["latitude", "longitude"]) {
        angles.push({ kind: "zero-negative", axis, value: "-0", format, digits });
      }
    }
  }
  return angles;
}

// Random, fixed and tiny angles go with every format and digit count; an
// edge case only with the format and digit count it is the edge of.
function displayFormatAngles() {
  const draw = mulberry32(SEED ^ 0xd15);
  const angles = [];
  const add = (kind, axis, value, only) => angles.push({ kind, axis, value: dec(value, only ? 15 : 12), ...only });
  for (let i = 0; i < 100; i += 1) add("random", "latitude", -90 + 180 * draw());
  for (let i = 0; i < 100; i += 1) add("random", "longitude", -180 + 360 * draw());
  for (const [axis, value] of [["latitude", "0"], ["latitude", "90"], ["latitude", "-90"], ["longitude", "0"], ["longitude", "180"], ["longitude", "-180"]]) {
    angles.push({ kind: "fixed", axis, value });
  }
  for (const axis of ["latitude", "longitude"]) {
    angles.push({ kind: "tiny", axis, value: "0.000000000001" }, { kind: "tiny", axis, value: "-0.000000000001" });
  }
  for (const digits of DISPLAY_DIGITS) {
    const unit = 10 ** -digits;
    for (const [axis, degrees] of [["latitude", 0], ["latitude", 39], ["latitude", 89], ["longitude", 0], ["longitude", 39], ["longitude", 179]]) {
      const dms = { format: "dms", digits };
      const ddm = { format: "ddm", digits };
      for (const sign of [1, -1]) {
        // Seconds 0.4 and 0.6 of a unit short of 60 (DMS), minutes likewise (DDM).
        add("carry-second", axis, sign * (degrees + 59 / 60 + (60 - 0.4 * unit) / 3600), dms);
        add("stay-second", axis, sign * (degrees + 59 / 60 + (60 - 0.6 * unit) / 3600), dms);
        add("carry-minute", axis, sign * (degrees + (60 - 0.4 * unit) / 60), ddm);
        add("stay-minute", axis, sign * (degrees + (60 - 0.6 * unit) / 60), ddm);
        // Beside half a unit of the last digit of 30 seconds and of 30 minutes.
        for (const offset of [-0.01, 0, 0.01]) {
          add("half-second", axis, sign * (degrees + 0.5 + ((0.5 + offset) * unit) / 3600), dms);
          add("half-minute", axis, sign * (degrees + (30 + (0.5 + offset) * unit) / 60), ddm);
        }
      }
    }
  }
  return angles;
}

function displayFormatVectors() {
  const header = ["id", "format", "axis", "digits", "value", "expected"];
  const angles = [...displayFormatAngles(), ...negativeZeroAngles()];
  const rows = [];
  for (const [format, component] of [["dms", "second"], ["ddm", "minute"]]) {
    for (const digits of DISPLAY_DIGITS) {
      const chosen = angles
        .map((angle, index) => ({ ...angle, index }))
        .filter((angle) => (angle.format ?? format) === format && (angle.digits ?? digits) === digits);
      const lines = chosen.map((angle) => `${component} ${angle.axis} ${digits} ${angle.value}`);
      const encoded = helper(["dms-encode"], lines);
      chosen.forEach((angle, index) => {
        if (isError(encoded[index])) throw new Error(`DMS::Encode ${lines[index]}: ${encoded[index]}`);
        rows.push([`${angle.kind}-${angle.axis}-${String(angle.index).padStart(4, "0")}-${format}-p${digits}`, format, angle.axis, digits, angle.value, encoded[index]]);
      });
    }
  }
  manifest.files.push({
    ...writeCsv("display-formats.csv", header, rows),
    source: "GeographicLib DMS::Encode(angle, SECOND (dms) or MINUTE (ddm), digits, LATITUDE or LONGITUDE, ':') via geographiclib-helper",
  });
}

// Angles whose minute or second value lies exactly halfway between two values
// with the given digits, as a double too: DMS::Encode rounds those to an even
// last digit. Minutes: odd multiples of 1/2^(3+digits) degree; seconds:
// 1/2^(5+digits). Random angles never hit one. Where GeoConvert offers the
// same digit count its own output must agree.
function displayTieVectors() {
  const draw = mulberry32(SEED ^ 0x71e5);
  const rows = [];
  for (const [format, component, shift] of [["dms", "second", 5], ["ddm", "minute", 3]]) {
    for (const digits of [0, 1, 2, 3, 4]) {
      const steps = 2 ** (shift + digits);
      const odd = steps <= 32
        ? Array.from({ length: steps / 2 }, (_, index) => 2 * index + 1)
        : Array.from({ length: 16 }, () => 2 * Math.floor((draw() * steps) / 2) + 1);
      for (const [axis, wholes] of [["latitude", [0, 1, 39, 89]], ["longitude", [0, 7, 100, 179]]]) {
        const values = wholes.flatMap((whole, i) =>
          odd.map((step, j) => String(((i + j) % 2 === 0 ? 1 : -1) * (whole + step / steps))));
        const encoded = helper(["dms-encode"], values.map((value) => `${component} ${axis} ${digits} ${value}`));
        const precision = component === "second" ? digits - 1 : digits - 3;
        if (component === "second" || digits < 2) {
          const pairs = values.map((value) => (axis === "latitude" ? `${value} 0` : `0 ${value}`));
          geoConvert(["-:", "-p", String(precision)], pairs).forEach((line, index) => {
            const text = line.split(/\s+/)[axis === "latitude" ? 0 : 1];
            if (text !== encoded[index]) throw new Error(`GeoConvert ${values[index]}: ${text} != ${encoded[index]}`);
          });
        }
        values.forEach((value, index) => {
          rows.push([`tie-${format}-p${digits}-${axis}-${String(index).padStart(2, "0")}`, format, axis, digits, value, encoded[index]]);
        });
        // With one digit more the same values are exact and end in 5: an odd
        // last digit that must stay, unlike the one of a tie.
        helper(["dms-encode"], values.map((value) => `${component} ${axis} ${digits + 1} ${value}`)).forEach((text, index) => {
          rows.push([`exact-${format}-p${digits + 1}-${axis}-${String(index).padStart(2, "0")}`, format, axis, digits + 1, values[index], text]);
        });
      }
    }
  }
  manifest.files.push({
    ...writeCsv("display-ties.csv", ["id", "format", "axis", "digits", "value", "expected"], rows),
    source: "GeographicLib DMS::Encode(angle, SECOND (dms) or MINUTE (ddm), digits, LATITUDE or LONGITUDE, ':') via geographiclib-helper; equal to GeoConvert -: for all dms rows and for ddm with 0 and 1 digits",
  });
}

// ---------------------------------------------------------------- NMEA text

// NMEA 0183 position text is the minute component of DMS::Encode with the
// ':' separator removed: 39:56.0019N -> 3956.0019N, 032:51.5845E ->
// 03251.5845E. The DDM angle set is reused at every digit count, so the same
// rounding and carry edge cases are covered. Parse rows use the same text;
// their expected value is degrees + minutes/60 computed with exact integer
// arithmetic, not with a double.
function nmeaExactDegrees(text) {
  const match = /^(\d+)(\d{2})(?:\.(\d+))?([NSEW])$/.exec(text);
  if (!match) throw new Error(`Unexpected NMEA text ${text}`);
  const [, degreeText, minuteText, fractionText = "", hemisphere] = match;
  const scale = 10n ** BigInt(fractionText.length);
  const minutes = BigInt(minuteText) * scale + BigInt(fractionText || "0");
  const numerator = BigInt(degreeText) * 60n * scale + minutes;
  const denominator = 60n * scale;
  const decimals = 20;
  const shift = 10n ** BigInt(decimals);
  let scaled = (numerator * shift) / denominator;
  const remainder = (numerator * shift) % denominator;
  if (remainder * 2n > denominator || (remainder * 2n === denominator && scaled % 2n === 1n)) {
    scaled += 1n;
  }
  const whole = scaled / shift;
  const fraction = (scaled % shift).toString().padStart(decimals, "0").replace(/0+$/, "");
  const negative = hemisphere === "S" || hemisphere === "W";
  return `${negative && (whole !== 0n || fraction) ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

function nmeaVectors() {
  const header = ["id", "kind", "axis", "digits", "value", "expected"];
  const angles = [...displayFormatAngles(), ...negativeZeroAngles()];
  const rows = [];
  for (const digits of DISPLAY_DIGITS) {
    const chosen = angles
      .map((angle, index) => ({ ...angle, index }))
      .filter((angle) => (angle.format ?? "ddm") === "ddm" && (angle.digits ?? digits) === digits);
    const lines = chosen.map((angle) => `minute ${angle.axis} ${digits} ${angle.value}`);
    const encoded = helper(["dms-encode"], lines);
    chosen.forEach((angle, index) => {
      if (isError(encoded[index])) throw new Error(`DMS::Encode ${lines[index]}: ${encoded[index]}`);
      const text = encoded[index].replace(":", "");
      const id = `${angle.kind}-${angle.axis}-${String(angle.index).padStart(4, "0")}-nmea-p${digits}`;
      rows.push([id, "format", angle.axis, digits, angle.value, text]);
      // -0 is exact: S/W zero parses back to -0, so keep the sign in the CSV.
      const parseExpected = angle.value === "-0" ? "-0" : nmeaExactDegrees(text);
      rows.push([`${id}-parse`, "parse", angle.axis, digits, text, parseExpected]);
    });
  }
  manifest.files.push({
    ...writeCsv("nmea.csv", header, rows),
    source: "GeographicLib DMS::Encode(angle, MINUTE, digits, LATITUDE or LONGITUDE, ':') via geographiclib-helper, ':' removed for NMEA layout; parse expected = degrees + minutes/60 by exact integer arithmetic",
  });
}

// ------------------------------------------------------ triaxial geodesics

// Geod3Solve prints positions, headings and lengths only: m12, M12 and M21
// are checked by finite differences in the tests, not against these files.
// The draws come after every other file's, so adding this section left the
// other files byte-identical.
const TRIAXIAL_ELLIPSOIDS = [
  { id: "CAYLEY", a: Math.SQRT2, b: 1, c: Math.SQRT1_2 },
  { id: "EARTH3", a: 6378172, b: 6378102, c: 6356752 },
  { id: "MILD", a: 1.2, b: 1.1, c: 1 },
  { id: "OBLATE", a: 6378137, b: 6378137, c: 6356752.314245 },
  { id: "PROLATE", a: 1, b: 0.8, c: 0.8 },
];
// Relative to b; covers Geod3Solve's own error near umbilical points
// (docs/TRIAXIAL_VALIDATION.md).
const TRIAXIAL_TOLERANCE = 1e-10;
const TRIAXIAL_HEADER = ["id", "ellipsoid", "a", "b", "c", "bet1", "omg1"];

function triaxialPairs() {
  const pairs = [];
  const add = (kind, bet1, omg1, bet2, omg2) => pairs.push({ kind, bet1, omg1, bet2, omg2 });
  for (let i = 0; i < 6; i += 1) add("random", sphereLatitude(), uniform(-180, 180), sphereLatitude(), uniform(-180, 180));
  for (let i = 0; i < 2; i += 1) {
    const bet1 = sphereLatitude();
    const omg1 = uniform(-180, 180);
    add("near-antipodal", bet1, omg1, Math.max(-90, Math.min(90, -bet1 + uniform(-1, 1))), omg1 + 180 + uniform(-1, 1) - (omg1 > 0 ? 360 : 0));
  }
  add("ellipse-equator", 0, uniform(-180, 180), 0, uniform(-180, 180));
  add("ellipse-meridian", uniform(-90, 90), 90, uniform(-90, 90), -90);
  add("umbilic-start", 90, 0, sphereLatitude(), uniform(-180, 180));
  add("umbilic-end", sphereLatitude(), uniform(-180, 180), -90, 180);
  add("near-umbilic", 90 - uniform(0, 1e-3), uniform(-1e-3, 1e-3), sphereLatitude(), uniform(-180, 180));
  const bet = sphereLatitude();
  const omg = uniform(-179, 179);
  add("short", bet, omg, bet + uniform(-1e-3, 1e-3), omg + uniform(-1e-3, 1e-3));
  return pairs;
}

function triaxialVectors() {
  const inverseRows = [];
  const directRows = [];
  for (const ellipsoid of TRIAXIAL_ELLIPSOIDS) {
    const axes = [ellipsoid.a, ellipsoid.b, ellipsoid.c].map(String);
    const tolerance = String(TRIAXIAL_TOLERANCE * ellipsoid.b);
    const pairs = triaxialPairs().map((pair) => ({
      ...pair,
      bet1: dec(pair.bet1, 12),
      omg1: dec(pair.omg1, 12),
      bet2: dec(pair.bet2, 12),
      omg2: dec(pair.omg2, 12),
    }));
    const inverse = runTool(GEOD3SOLVE, ["-i", "-t", ...axes, "-p", "15"], pairs.map((p) => `${p.bet1} ${p.omg1} ${p.bet2} ${p.omg2}`));
    pairs.forEach((pair, index) => {
      const [alp1, alp2, s12] = inverse[index].split(/\s+/);
      if (!(Number(s12) > 0)) throw new Error(`Geod3Solve inverse ${ellipsoid.id} ${pair.kind}: ${inverse[index]}`);
      inverseRows.push([`${ellipsoid.id}-${pair.kind}-${String(index).padStart(2, "0")}`, ellipsoid.id, ...axes, pair.bet1, pair.omg1, pair.bet2, pair.omg2, alp1, alp2, s12, tolerance]);
    });
    const starts = [];
    for (let i = 0; i < 12; i += 1) starts.push({ kind: "random", bet1: sphereLatitude(), omg1: uniform(-180, 180) });
    starts.push({ kind: "umbilic", bet1: 90, omg1: 0 }, { kind: "umbilic", bet1: -90, omg1: 180 });
    starts.push({ kind: "ellipse", bet1: 0, omg1: uniform(-180, 180) }, { kind: "ellipse", bet1: uniform(-90, 90), omg1: 90 });
    const lines = starts.map((start) => ({
      ...start,
      bet1: dec(start.bet1, 12),
      omg1: dec(start.omg1, 12),
      alp1: dec(uniform(-180, 180), 12),
      s12: dec(uniform(0, 4) * ellipsoid.b, 6),
    }));
    const direct = runTool(GEOD3SOLVE, ["-t", ...axes, "-p", "15"], lines.map((l) => `${l.bet1} ${l.omg1} ${l.alp1} ${l.s12}`));
    lines.forEach((line, index) => {
      const [bet2, omg2, alp2] = direct[index].split(/\s+/);
      directRows.push([`${ellipsoid.id}-${line.kind}-${String(index).padStart(2, "0")}`, ellipsoid.id, ...axes, line.bet1, line.omg1, line.alp1, line.s12, bet2, omg2, alp2, tolerance]);
    });
  }
  manifest.files.push({
    ...writeCsv("triaxial-inverse.csv", [...TRIAXIAL_HEADER, "bet2", "omg2", "expected_alp1", "expected_alp2", "expected_s12", "tolerance"], inverseRows),
    source: "Geod3Solve -i -t a b c -p 15 (alp1, alp2, s12)",
  });
  manifest.files.push({
    ...writeCsv("triaxial-direct.csv", [...TRIAXIAL_HEADER, "alp1", "s12", "expected_bet2", "expected_omg2", "expected_alp2", "tolerance"], directRows),
    source: "Geod3Solve -t a b c -p 15 (bet2, omg2, alp2)",
  });
}

// Pairs where the coarse 2-degree fan kept a longer geodesic than the fine
// oracle (contracts/tools/find-triaxial-misses.mjs, seed 1). The refinement
// around every coarse seed must find the shortest line. Geod3Solve supplies
// the same columns as triaxial-inverse.csv, with the 1e-13 distance tolerance
// the refinement is held to.
const TRIAXIAL_SHORTEST = [
  [-90, -173.41075549833477, 90, 19.639984499663115],
  [90, -52.09602098912001, -90, 162.9167571477592],
  [90, 101.7672086879611, -90, -26.43615882843733],
  [90, 166.10869794152677, -90, 42.44840710423887],
  [-90, -51.417040480300784, 90, 163.16091142594814],
  [87, 40, -87, -74],
  [90, 52.00402549467981, -90, 162.93108106590807],
  [85, 116, -85, -133],
  [-80, 119, 80, -131],
  [88, -15, -88, 175],
];

function triaxialShortestVectors() {
  const ellipsoid = TRIAXIAL_ELLIPSOIDS.find((entry) => entry.id === "CAYLEY");
  const axes = [ellipsoid.a, ellipsoid.b, ellipsoid.c].map(String);
  const pairs = TRIAXIAL_SHORTEST.map(([bet1, omg1, bet2, omg2]) => ({
    bet1: dec(bet1, 12),
    omg1: dec(omg1, 12),
    bet2: dec(bet2, 12),
    omg2: dec(omg2, 12),
  }));
  const inverse = runTool(GEOD3SOLVE, ["-i", "-t", ...axes, "-p", "15"], pairs.map((p) => `${p.bet1} ${p.omg1} ${p.bet2} ${p.omg2}`));
  const rows = pairs.map((pair, index) => {
    const [alp1, alp2, s12] = inverse[index].split(/\s+/);
    if (!(Number(s12) > 0)) throw new Error(`Geod3Solve inverse CAYLEY-shortest-${index}: ${inverse[index]}`);
    return [`CAYLEY-shortest-${String(index).padStart(2, "0")}`, ellipsoid.id, ...axes, pair.bet1, pair.omg1, pair.bet2, pair.omg2, alp1, alp2, s12, "1e-13"];
  });
  manifest.files.push({
    ...writeCsv("triaxial-shortest.csv", [...TRIAXIAL_HEADER, "bet2", "omg2", "expected_alp1", "expected_alp2", "expected_s12", "tolerance"], rows),
    source: "Geod3Solve -i -t a b c -p 15 (alp1, alp2, s12)",
  });
}

// Pairs whose headings follow a convention of GeographicLib rather than the
// geodesic equations: both points on the ellipse bet = 0, where a line that
// leaves the ellipse is as short as its mirror image across z = 0, and
// umbilical points, where one direction carries two heading labels. The
// expected headings are what Geod3Solve prints. This section draws from its
// own generator, so every other file stays byte-identical.
const CONVENTION_SEED = 0xc0471;

function triaxialConventionVectors() {
  const next = mulberry32(CONVENTION_SEED);
  const u = (min, max) => min + next() * (max - min);
  const coin = () => next() < 0.5;
  const umbilic = () => ({ bet: coin() ? 90 : -90, omg: coin() ? 0 : 180 });
  // Plane points: 70% on the ellipse omg = 0 / 180 (bet free), the rest on
  // the ellipse bet = +-90 away from the umbilics.
  const planePoint = () =>
    next() < 0.7
      ? { bet: u(-89, 89), omg: coin() ? 0 : 180 }
      : { bet: coin() ? 90 : -90, omg: (coin() ? -1 : 1) * u(1, 179) };
  const spherePoint = () => ({ bet: (Math.asin(2 * next() - 1) * 180) / Math.PI, omg: u(-180, 180) });
  const planePairs = (count) => Array.from({ length: count }, () => [umbilic(), planePoint()]);

  const rows = [];
  const add = (prefix, ellipsoid, equator, pairs) =>
    pairs.forEach((pair, index) =>
      rows.push({
        id: `${prefix}${String(index).padStart(2, "0")}`,
        ellipsoid,
        equator,
        bet1: dec(pair[0].bet, 6),
        omg1: dec(pair[0].omg, 6),
        bet2: dec(pair[1].bet, 6),
        omg2: dec(pair[1].omg, 6),
      }),
    );
  const CAYLEY = TRIAXIAL_ELLIPSOIDS.find((entry) => entry.id === "CAYLEY");
  const MILD = TRIAXIAL_ELLIPSOIDS.find((entry) => entry.id === "MILD");
  const equatorPairs = (count) => Array.from({ length: count }, () => [{ bet: 0, omg: u(-179, 179) }, { bet: 0, omg: u(-179, 179) }]);
  add("CAYLEY-equator-", CAYLEY, true, equatorPairs(40));
  add("MILD-equator-", MILD, true, equatorPairs(20));
  add("CAYLEY-umbilic-start-", CAYLEY, false, planePairs(48));
  // The same construction drawn afresh and reversed: plane point -> umbilic.
  add("CAYLEY-umbilic-end-", CAYLEY, false, planePairs(48).map(([umb, point]) => [point, umb]));
  const UMBILLICS = [
    { bet: 90, omg: 0 },
    { bet: 90, omg: 180 },
    { bet: -90, omg: 0 },
    { bet: -90, omg: 180 },
  ];
  const antipodal = (p, q) => p.bet === -q.bet && Math.abs(p.omg - q.omg) === 180;
  const umbilicPairs = [];
  for (const p of UMBILLICS) {
    for (const q of UMBILLICS) {
      if (p !== q && !antipodal(p, q)) umbilicPairs.push([p, q]);
    }
  }
  add("CAYLEY-umbilic-pair-", CAYLEY, false, umbilicPairs);
  add("CAYLEY-umbilic-random-", CAYLEY, false, [
    ...Array.from({ length: 24 }, () => [umbilic(), spherePoint()]),
    ...Array.from({ length: 24 }, () => [spherePoint(), umbilic()]),
  ]);

  const kept = rows.filter((row) => !(row.bet1 === row.bet2 && row.omg1 === row.omg2));
  const output = new Array(kept.length);
  const groups = new Map();
  kept.forEach((row, index) => {
    if (!groups.has(row.ellipsoid)) groups.set(row.ellipsoid, []);
    groups.get(row.ellipsoid).push(index);
  });
  for (const [ellipsoid, indices] of groups) {
    const axes = [ellipsoid.a, ellipsoid.b, ellipsoid.c].map(String);
    const lines = indices.map((index) => `${kept[index].bet1} ${kept[index].omg1} ${kept[index].bet2} ${kept[index].omg2}`);
    runTool(GEOD3SOLVE, ["-i", "-t", ...axes, "-p", "15"], lines).forEach((line, k) => {
      output[indices[k]] = line;
    });
  }
  const csvRows = [];
  kept.forEach((row, index) => {
    if (isError(output[index])) return;
    const [alp1, alp2, s12] = output[index].split(/\s+/);
    if (!(Number(s12) > 0)) throw new Error(`Geod3Solve inverse ${row.id}: ${output[index]}`);
    // A line leaving the plane has an equally short mirror image.
    const ambiguous = row.equator && Math.abs(Math.cos((Number(alp1) * Math.PI) / 180)) > 1e-9 ? "1" : "0";
    const [a, b, c] = [row.ellipsoid.a, row.ellipsoid.b, row.ellipsoid.c].map(String);
    csvRows.push([row.id, row.ellipsoid.id, a, b, c, row.bet1, row.omg1, row.bet2, row.omg2, alp1, alp2, s12, ambiguous]);
  });
  manifest.files.push({
    ...writeCsv(
      "triaxial-conventions.csv",
      ["id", "ellipsoid", "a", "b", "c", "bet1", "omg1", "bet2", "omg2", "expected_alp1", "expected_alp2", "expected_s12", "ambiguous"],
      csvRows,
    ),
    source: "Geod3Solve -i -t a b c -p 15 (alp1, alp2, s12)",
  });
}

// Pairs whose first point is an umbilic and whose second point lies within 1
// degree of the antipodal umbilic. There the reduced length is small and the
// Newton iteration of the inverse problem converges slowly, so the distance is
// the quantity to hold to 5e-14; the headings are ill-conditioned and are not
// compared. This section draws from its own generator, so every other file
// stays byte-identical.
function triaxialUmbilicFarVectors() {
  const ellipsoid = TRIAXIAL_ELLIPSOIDS.find((entry) => entry.id === "CAYLEY");
  const axes = [ellipsoid.a, ellipsoid.b, ellipsoid.c].map(String);
  const next = mulberry32(0x0b111c);
  const u = (min, max) => min + next() * (max - min);
  const coin = () => next() < 0.5;
  const pairs = [];
  for (let index = 0; index < 100; index += 1) {
    const bet1 = coin() ? 90 : -90;
    const omg1 = coin() ? 0 : 180;
    const d1 = u(0, 1);
    const d2 = u(-1, 1);
    // The antipodal umbilic (-bet1, omg1 + 180), with bet2 moved towards 0 by
    // d1 and omg2 back inside (-180, 180].
    let omg2 = omg1 + 180 + d2;
    if (omg2 > 180) omg2 -= 360;
    if (omg2 <= -180) omg2 += 360;
    pairs.push({
      id: `CAYLEY-umbilic-far-${String(index).padStart(2, "0")}`,
      bet1: dec(bet1, 6),
      omg1: dec(omg1, 6),
      bet2: dec(-bet1 + Math.sign(bet1) * d1, 6),
      omg2: dec(omg2, 6),
    });
  }
  const inverse = runTool(GEOD3SOLVE, ["-i", "-t", ...axes, "-p", "15"], pairs.map((p) => `${p.bet1} ${p.omg1} ${p.bet2} ${p.omg2}`));
  const rows = [];
  pairs.forEach((pair, index) => {
    if (isError(inverse[index])) return;
    const [alp1, alp2, s12] = inverse[index].split(/\s+/);
    if (!(Number(s12) > 0)) throw new Error(`Geod3Solve inverse ${pair.id}: ${inverse[index]}`);
    rows.push([pair.id, ellipsoid.id, ...axes, pair.bet1, pair.omg1, pair.bet2, pair.omg2, alp1, alp2, s12, "5e-14"]);
  });
  manifest.files.push({
    ...writeCsv("triaxial-umbilic-far.csv", [...TRIAXIAL_HEADER, "bet2", "omg2", "expected_alp1", "expected_alp2", "expected_s12", "tolerance"], rows),
    source: "Geod3Solve -i -t a b c -p 15 (alp1, alp2, s12)",
  });
}

// Direct problems whose end point is compared with Geod3Solve to 5e-14. The
// integrator's round-off accumulates over the macro steps, so the end point
// can be off by about 1.3e-13 even where m12 and M12 meet 1e-13. This section
// draws from its own generator, so every other file stays byte-identical.
function triaxialDirectAccuracyVectors() {
  const ellipsoid = TRIAXIAL_ELLIPSOIDS.find((entry) => entry.id === "CAYLEY");
  const axes = [ellipsoid.a, ellipsoid.b, ellipsoid.c].map(String);
  const next = mulberry32(0xd17ec7);
  const u = (min, max) => min + next() * (max - min);
  const sphereLatitude = () => (Math.asin(u(-1, 1)) * 180) / Math.PI;
  const lines = [];
  for (let index = 0; index < 500; index += 1) {
    lines.push({
      id: `CAYLEY-direct-accuracy-${String(index).padStart(3, "0")}`,
      bet1: dec(sphereLatitude(), 9),
      omg1: dec(u(-180, 180), 9),
      alp1: dec(u(-180, 180), 9),
      s12: dec(u(0, 4.4), 9),
    });
  }
  const direct = runTool(GEOD3SOLVE, ["-t", ...axes, "-p", "15"], lines.map((l) => `${l.bet1} ${l.omg1} ${l.alp1} ${l.s12}`));
  const rows = lines.map((line, index) => {
    const [bet2, omg2, alp2] = direct[index].split(/\s+/);
    return [line.id, ellipsoid.id, ...axes, line.bet1, line.omg1, line.alp1, line.s12, bet2, omg2, alp2, "5e-14"];
  });
  manifest.files.push({
    ...writeCsv("triaxial-direct-accuracy.csv", [...TRIAXIAL_HEADER, "alp1", "s12", "expected_bet2", "expected_omg2", "expected_alp2", "tolerance"], rows),
    source: "Geod3Solve -t a b c -p 15 (bet2, omg2, alp2)",
  });
}

// A pair near a caustic (m12 about 1.6e-3) from the seed-31 synthetic set of
// make-geod3-synthetic.mjs, and its images under the mirror symmetries of the
// ellipsoid (bet -> -bet; omg -> -omg, 180 - omg, omg + 180) with and without
// swapping the two points. The miss distance is small over a wide range of
// azimuths there and its local minimum lies about five degrees from the line
// through point 2, so a search seeded only by minima of the miss returned a
// line 0.6 b longer. No random numbers are drawn, so every other file stays
// byte-identical.
const TRIAXIAL_CAUSTIC = [50.862682105, 9.729093444, -50.864195166783205, 159.053383641444498];

function triaxialCausticVectors() {
  const ellipsoid = TRIAXIAL_ELLIPSOIDS.find((entry) => entry.id === "CAYLEY");
  const axes = [ellipsoid.a, ellipsoid.b, ellipsoid.c].map(String);
  const wrap = (omega) => (omega > 180 ? omega - 360 : omega <= -180 ? omega + 360 : omega);
  const omegaMaps = [(omega) => omega, (omega) => -omega, (omega) => wrap(180 - omega), (omega) => wrap(omega + 180)];
  const [bet1, omg1, bet2, omg2] = TRIAXIAL_CAUSTIC;
  const pairs = [];
  for (const swap of [false, true]) {
    for (const sign of [1, -1]) {
      for (const map of omegaMaps) {
        const [b1, o1, b2, o2] = swap ? [bet2, omg2, bet1, omg1] : [bet1, omg1, bet2, omg2];
        pairs.push({ bet1: dec(sign * b1, 15), omg1: dec(map(o1), 15), bet2: dec(sign * b2, 15), omg2: dec(map(o2), 15) });
      }
    }
  }
  const inverse = runTool(GEOD3SOLVE, ["-i", "-t", ...axes, "-p", "15"], pairs.map((p) => `${p.bet1} ${p.omg1} ${p.bet2} ${p.omg2}`));
  const rows = pairs.map((pair, index) => {
    const [alp1, alp2, s12] = inverse[index].split(/\s+/);
    if (!(Number(s12) > 0)) throw new Error(`Geod3Solve inverse CAYLEY-caustic-${index}: ${inverse[index]}`);
    return [`CAYLEY-caustic-${String(index).padStart(2, "0")}`, ellipsoid.id, ...axes, pair.bet1, pair.omg1, pair.bet2, pair.omg2, alp1, alp2, s12, "1e-13"];
  });
  manifest.files.push({
    ...writeCsv("triaxial-caustic.csv", [...TRIAXIAL_HEADER, "bet2", "omg2", "expected_alp1", "expected_alp2", "expected_s12", "tolerance"], rows),
    source: "Geod3Solve -i -t a b c -p 15 (alp1, alp2, s12)",
  });
}

// Two point pairs on the cut locus of point 1 (bet2 = -bet1) next to its
// conjugate point: two equally short lines leave with headings alp and
// 180 - alp, about 0.2-0.7 degrees from 90, and a slightly longer third line
// leaves between them. They are Geod3Test rows 497448 and 497603, where the
// first hold-out run (17 November 2026) found the middle line and one outer
// line but not the other, and so did not report `ambiguous`. Each pair is
// written in its 16 symmetric forms, as for the caustic pair; Geod3Solve may
// return either shortest line, and the tests accept both.
const TRIAXIAL_CUT_LOCUS = [
  [-32, 102, 32, -155],
  [-55, -60, 55, 44],
];

function triaxialCutLocusVectors() {
  const ellipsoid = TRIAXIAL_ELLIPSOIDS.find((entry) => entry.id === "CAYLEY");
  const axes = [ellipsoid.a, ellipsoid.b, ellipsoid.c].map(String);
  const wrap = (omega) => (omega > 180 ? omega - 360 : omega <= -180 ? omega + 360 : omega);
  const omegaMaps = [(omega) => omega, (omega) => -omega, (omega) => wrap(180 - omega), (omega) => wrap(omega + 180)];
  const pairs = [];
  for (const [bet1, omg1, bet2, omg2] of TRIAXIAL_CUT_LOCUS) {
    for (const swap of [false, true]) {
      for (const sign of [1, -1]) {
        for (const map of omegaMaps) {
          const [b1, o1, b2, o2] = swap ? [bet2, omg2, bet1, omg1] : [bet1, omg1, bet2, omg2];
          pairs.push({ bet1: dec(sign * b1, 15), omg1: dec(map(o1), 15), bet2: dec(sign * b2, 15), omg2: dec(map(o2), 15) });
        }
      }
    }
  }
  const inverse = runTool(GEOD3SOLVE, ["-i", "-t", ...axes, "-p", "15"], pairs.map((p) => `${p.bet1} ${p.omg1} ${p.bet2} ${p.omg2}`));
  const rows = pairs.map((pair, index) => {
    const [alp1, alp2, s12] = inverse[index].split(/\s+/);
    if (!(Number(s12) > 0)) throw new Error(`Geod3Solve inverse CAYLEY-cut-locus-${index}: ${inverse[index]}`);
    return [`CAYLEY-cut-locus-${String(index).padStart(2, "0")}`, ellipsoid.id, ...axes, pair.bet1, pair.omg1, pair.bet2, pair.omg2, alp1, alp2, s12, "1e-13"];
  });
  manifest.files.push({
    ...writeCsv("triaxial-cut-locus.csv", [...TRIAXIAL_HEADER, "bet2", "omg2", "expected_alp1", "expected_alp2", "expected_s12", "tolerance"], rows),
    source: "Geod3Solve -i -t a b c -p 15 (alp1, alp2, s12)",
  });
}

// geod3test-sample.csv is written by contracts/tools/build-geod3test-sample.mjs
// from Karney's Geod3Test-v1.txt, which is not distributed with this
// repository. As for geodtest-sample.csv, its manifest entry is recorded here
// so that running this script does not drop it.
function geod3testSample() {
  manifest.files.push({
    name: "geod3test-sample.csv",
    rows: 1000,
    sha256: "7f57f282768d83fca3fb41f96dd31ec5c183e23ffea782da579e0a33a45e5078",
    source: "Karney's Geod3Test-v1.txt, DOI 10.5281/zenodo.12510796, CC0-1.0, MD5 495983cb4d8128d1543a22ebd26617d6",
    selection: "awk 'BEGIN{print \"id,bet1,omg1,alp1,bet2,omg2,alp2,s12,m12,M12,M21\"} (NR-1)%500==0 {printf \"geod3test-%06d,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s\\n\", NR-1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10}' Geod3Test-v1.txt",
  });
}

// ------------------------------------------------------- geodetic / ECEF

// CartConvert -p 9 prints 9 decimals for X, Y, Z and h, and 14 decimals for
// latitude and longitude (prec + 5); -r swaps the two groups.
const ECEF_FORWARD_TOLERANCE = "1e-8"; // metres per component
const ECEF_REVERSE_LATLON_TOLERANCE = "1e-11"; // degrees
const ECEF_REVERSE_HEIGHT_TOLERANCE = "1e-8"; // metres

function ecefForwardInputs() {
  const points = [];
  const add = (id, lat, lon, height) => points.push({
    id,
    latitude: dec(lat, 12),
    longitude: dec(lon, 12),
    height: dec(height, 9),
  });
  for (let index = 0; index < 1000; index += 1) {
    add(`forward-random-${String(index).padStart(4, "0")}`,
      sphereLatitude(), uniform(-180, 180), uniform(-10000, 100000));
  }
  // A second sample up to geostationary and GPS-like altitudes.
  for (let index = 0; index < 100; index += 1) {
    add(`forward-high-${String(index).padStart(3, "0")}`,
      sphereLatitude(), uniform(-180, 180), uniform(100000, 40000000));
  }
  for (const latitude of [-90, 90]) {
    for (const longitude of [-180, -135, -90, -45, 0, 45, 90, 135, 179.999999999]) {
      add(`forward-pole-${latitude}-${longitude}`, latitude, longitude, 0);
    }
  }
  for (const longitude of [-180, -90, 0, 90, 180]) {
    add(`forward-equator-${longitude}`, 0, longitude, 0);
    add(`forward-equator-${longitude}-high`, 0, longitude, 100000);
  }
  for (const latitude of [-45, 45]) {
    for (const longitude of [-180, -90, 0, 90, 180]) {
      add(`forward-meridian-${latitude}-${longitude}`, latitude, longitude, 0);
    }
  }
  for (const height of [
    -6376752.314245179, -6370000, -6356752.314245179, -6356752, -6300000,
    -6000000, -5000000, -1000000, 0, 1000, 100000, 1000000, 10000000,
    20000000, 35786000, 40000000,
  ]) {
    add(`forward-height-${dec(height, 9)}`, 39.933365, 32.859742, height);
    add(`forward-height-pole-${dec(height, 9)}`, 90, 0, height);
  }
  add("forward-centre-from-equator", 0, 0, -6378137);
  add("forward-centre-from-pole", 90, 0, -6356752.314245179);
  return points;
}

function ecefReverseInputs() {
  const points = [];
  const add = (id, x, y, z, allowSkip = false) => points.push({
    id,
    x: typeof x === "string" ? x : dec(x, 9),
    y: typeof y === "string" ? y : dec(y, 9),
    z: typeof z === "string" ? z : dec(z, 9),
    allowSkip,
  });

  // 1,000 points near the surface, made by letting CartConvert turn random
  // geodetic points into X/Y/Z. The reverse run then starts from those
  // Cartesian values, not from the generating latitudes.
  const surface = Array.from({ length: 1000 }, (_, index) => ({
    id: `reverse-surface-${String(index).padStart(4, "0")}`,
    latitude: dec(sphereLatitude(), 12),
    longitude: dec(uniform(-180, 180), 12),
    height: dec(uniform(-10000, 100000), 9),
  }));
  const forward = runTool(
    CARTCONVERT,
    ["-p", "9"],
    surface.map((point) => `${point.latitude} ${point.longitude} ${point.height}`),
  );
  surface.forEach((point, index) => {
    const [x, y, z] = forward[index].split(/\s+/);
    add(point.id, x, y, z);
  });

  // 200 far points: random direction, radius 7,000-40,000 km.
  for (let index = 0; index < 200; index += 1) {
    const cosPhi = uniform(-1, 1);
    const sinPhi = Math.sqrt(1 - cosPhi * cosPhi);
    const longitude = uniform(-180, 180);
    const [sinLambda, cosLambda] = [Math.sin(longitude * Math.PI / 180), Math.cos(longitude * Math.PI / 180)];
    const radius = uniform(7000000, 40000000);
    add(`reverse-far-${String(index).padStart(3, "0")}`,
      radius * sinPhi * cosLambda,
      radius * sinPhi * sinLambda,
      radius * cosPhi);
  }

  // Points near the centre: radius below 10 km, including the axis and the
  // equatorial plane. Longitudes are stable at these radii; the exact axis
  // rows are excluded from the longitude comparison by the tests.
  add("reverse-centre", 0, 0, 0);
  for (const radius of [1, 10, 100, 1000, 5000, 9999]) {
    add(`reverse-axis-x-${radius}`, radius, 0, 0);
    add(`reverse-axis-negx-${radius}`, -radius, 0, 0);
    add(`reverse-axis-y-${radius}`, 0, radius, 0);
    add(`reverse-axis-negy-${radius}`, 0, -radius, 0);
    add(`reverse-axis-z-${radius}`, 0, 0, radius);
    add(`reverse-axis-negz-${radius}`, 0, 0, -radius);
    add(`reverse-equator-diagonal-${radius}`, radius, radius, 0);
    add(`reverse-equator-negdiagonal-${radius}`, -radius, radius, 0);
    add(`reverse-meridian-diagonal-${radius}`, radius, 0, radius);
    add(`reverse-meridian-negdiagonal-${radius}`, radius, 0, -radius);
  }
  add("reverse-near-axis-x", 1000, 1, 0);
  add("reverse-near-axis-y", 1, 1000, 0);
  add("reverse-near-equator-z", 3000, 4000, 1);

  // Tiny and huge Cartesian inputs. CartConvert may reject values its parser
  // cannot read (5e-324) or return a non-finite number; keep only the rows
  // whose three outputs are finite.
  const extremes = [
    ["reverse-tiny-axis-north", "1e-200", "1e-200", "6356752.3"],
    ["reverse-tiny-axis-south", "1e-200", "1e-200", "-6356752.3"],
    ["reverse-tiny-equator", "1e-200", "1e-200", "0"],
    ["reverse-tiny-negdiagonal", "1e-300", "-1e-300", "1000"],
    ["reverse-subnormal-x", "5e-324", "0", "1"],
    ["reverse-huge-x", "1e300", "0", "0"],
    ["reverse-huge-negz", "0", "0", "-1e300"],
    ["reverse-huge-diagonal", "1e300", "1e300", "1e300"],
    ["reverse-huge-equator", "1e200", "1e200", "0"],
  ];
  for (const [id, x, y, z] of extremes) add(id, x, y, z, true);
  return points;
}

function ecefVectors() {
  const header = [
    "id", "direction", "latitude", "longitude", "height", "x", "y", "z",
    "expected_x", "expected_y", "expected_z",
    "expected_latitude", "expected_longitude", "expected_height",
    "tolerance_x_metres", "tolerance_y_metres", "tolerance_z_metres",
    "tolerance_latitude_degrees", "tolerance_longitude_degrees",
    "tolerance_height_metres",
  ];
  const rows = [];
  const forward = ecefForwardInputs();
  const forwardOutput = runTool(
    CARTCONVERT,
    ["-p", "9"],
    forward.map((point) => `${point.latitude} ${point.longitude} ${point.height}`),
  );
  forward.forEach((point, index) => {
    if (isError(forwardOutput[index])) throw new Error(`CartConvert refused ${point.id}: ${forwardOutput[index]}`);
    const [x, y, z] = forwardOutput[index].split(/\s+/);
    rows.push([
      point.id, "forward", point.latitude, point.longitude, point.height,
      "", "", "", x, y, z, "", "", "",
      ECEF_FORWARD_TOLERANCE, ECEF_FORWARD_TOLERANCE, ECEF_FORWARD_TOLERANCE,
      "", "", "",
    ]);
  });
  const reverse = ecefReverseInputs();
  const reverseOutput = runTool(
    CARTCONVERT,
    ["-r", "-p", "9"],
    reverse.map((point) => `${point.x} ${point.y} ${point.z}`),
  );
  reverse.forEach((point, index) => {
    const fields = reverseOutput[index].split(/\s+/);
    if (isError(reverseOutput[index]) || fields.length !== 3
        || fields.some((value) => !Number.isFinite(Number(value)))) {
      if (point.allowSkip) {
        skip("ecef.csv", "CartConvert rejects or returns non-finite output", point.id);
        return;
      }
      throw new Error(`CartConvert refused ${point.id}: ${reverseOutput[index]}`);
    }
    const [latitude, longitude, height] = fields;
    // For far points an absolute 1e-8 m height limit is below the ulp of the
    // number itself; use 1e-15 |h| there (contracts/README.md).
    const distance = Math.hypot(
      Number(point.x), Number(point.y), Number(point.z),
    );
    const heightTolerance = distance > 1e9
      ? (1e-15 * Math.abs(Number(height))).toExponential(15)
      : ECEF_REVERSE_HEIGHT_TOLERANCE;
    rows.push([
      point.id, "reverse", "", "", "", point.x, point.y, point.z,
      "", "", "", latitude, longitude, height,
      "", "", "",
      ECEF_REVERSE_LATLON_TOLERANCE, ECEF_REVERSE_LATLON_TOLERANCE,
      heightTolerance,
    ]);
  });
  manifest.files.push({
    ...writeCsv("ecef.csv", header, rows),
    source: "CartConvert -p 9 (forward: lat lon h -> x y z) and CartConvert -r -p 9 (reverse: x y z -> lat lon h)",
  });
}

/**
 * MGRS squares written again at every precision: the code of the square's
 * centre, as GeoConvert gives it, with the zone of the source code. Has its
 * own random sequence, so that the other files keep theirs.
 */
function mgrsCells() {
  const next = mulberry32(20261227);
  const between = (low, high) => low + next() * (high - low);
  const whole = (low, high) => Math.floor(between(low, high + 1));
  const longitude = () => between(-180, 180);
  const groups = [
    [500, () => [between(-80, 84), longitude()]],
    [150, () => [between(84, 90), longitude()]],
    [150, () => [between(-90, -80), longitude()]],
    [150, () => [between(56, 64), between(0, 12)]], // Norway
    [150, () => [between(72, 84), between(0, 42)]], // Svalbard
    [150, () => [between(-0.02, 0.02), longitude()]],
    [200, () => [between(-80, 84), Math.max(-180, Math.min(180, 6 * whole(-30, 30) + between(-0.02, 0.02)))]],
    [200, () => [8 * whole(-10, 9) + between(-0.02, 0.02), longitude()]],
    [200, () => [between(36, 42), between(26, 45)]],
  ];
  const points = groups.flatMap(([count, make]) => Array.from({ length: count }, () => make().map((value) => dec(value)).join(" ")));
  const sources = [
    "36SVK88", "36SVK88002000", "08SKD246261", "36XVV99", "36DUQ09", "31NAA0000000000", "60NYF9999900000",
    "01NBA0000000000", "36MWE0000099999", "36NWF00", "YZG00", "ZAH00", "ATM00", "BAN99", "32VKR00", "31XFL11", "33XVG99",
  ];
  for (let precision = 0; precision <= 5; precision += 1) {
    const lines = points.filter((_, index) => index % 6 === precision);
    sources.push(...geoConvert(["-m", "-p", String(precision - 5)], lines).filter((line) => !isError(line)));
  }
  const unique = [...new Set(sources)];
  const columns = [0, 1, 2, 3, 4, 5].map((precision) => geoConvert(["-m", "-p", String(precision - 5)], unique));
  columns.push(geoConvert(["-u", "-p", "3"], unique));
  const rows = [];
  unique.forEach((source, index) => {
    const cells = columns.map((column) => column[index]);
    if (cells.some(isError)) skip("mgrs-cell.csv", "GeoConvert refuses the square or its centre");
    else rows.push([source, ...cells]);
  });
  manifest.files.push({
    ...writeCsv("mgrs-cell.csv", ["source", "p0", "p1", "p2", "p3", "p4", "p5", "utm_ups"], rows),
    source: "GeoConvert -m -p (precision-5) and GeoConvert -u -p 3 on MGRS input",
  });
}

// ------------------------------------------------------------------ run

const forwardRows = utmUpsForward();
utmUpsInverse(forwardRows);
const codes = mgrsForward();
mgrsReverse(codes);
mgrsFromGrid(forwardRows);
mgrsCells();
mgrsSquares();
crsVectors();
geodesicInverse();
geodesicDirect();
geodesicEllipsoids();
geodtestSample();
garsVectors();
georefVectors();
triaxialVectors();
triaxialShortestVectors();
triaxialConventionVectors();
triaxialUmbilicFarVectors();
triaxialDirectAccuracyVectors();
triaxialCausticVectors();
triaxialCutLocusVectors();
geod3testSample();
displayFormatVectors();
displayTieVectors();
ecefVectors();
nmeaVectors();

manifest.skipped = skipped;
// Files that this script does not write keep the entry that
// update-manifest.mjs gave them.
const written = new Set(manifest.files.map((file) => file.name));
manifest.files.push(...readManifest(VECTOR_DIR).files.filter((file) => !written.has(file.name)));
writeManifest(VECTOR_DIR, manifest);
console.log(JSON.stringify(manifest, null, 2));
