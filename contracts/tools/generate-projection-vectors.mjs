#!/usr/bin/env node
// Writes four files of contracts/test-vectors and their manifest entries:
//   grid-factors.csv  convergence and scale of UTM and UPS
//   local-frame.csv   east, north, up in a local frame, and back
//   turkiye-tm.csv    the TUREF and ED50 projections of contracts/turkiye-crs.csv
//   wgs84-proj.csv    UTM, UPS and ECEF of WGS 84, from PROJ alone: a second
//                     opinion next to the files that come from GeographicLib
// Expected values are copied from the output of GeographicLib and PROJ tools;
// the library under test is never imported. check_projection_vectors.py judges
// the same files with 50-digit arithmetic.
//
// Usage: node contracts/tools/generate-projection-vectors.mjs [--check] [FILE...]
//   --check  write nothing; exit 1 if a file differs from what the tools say
//   FILE     only these files (default: all four)
//
// Needs GeographicLib (GeoConvert, TransverseMercatorProj, ConicProj,
// CartConvert, GeodSolve) and PROJ (cs2cs) in PATH. Every file has its own seed,
// so a change to one leaves the others as they are. The files were made with
// GeographicLib 2.7 and PROJ 9.9.0 (EPSG dataset v13.102); other versions are
// refused.

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { updateManifest } from "./lib/manifest.mjs";
import { requireToolVersions } from "./lib/tool-versions.mjs";

const CONTRACTS = fileURLToPath(new URL("../", import.meta.url));
const VECTOR_DIR = path.join(CONTRACTS, "test-vectors");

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

function randomSource(seed) {
  const random = mulberry32(seed);
  const uniform = (min, max) => min + random() * (max - min);
  return {
    uniform,
    integer: (min, max) => Math.floor(uniform(min, max + 1)),
    logUniform: (min, max) => Math.exp(uniform(Math.log(min), Math.log(max))),
    sphereLatitude: (south = -90, north = 90) =>
      (Math.asin(uniform(Math.sin((south * Math.PI) / 180), Math.sin((north * Math.PI) / 180))) * 180) / Math.PI,
  };
}

// Decimal text without trailing zeros. The same text goes to the tool and into
// the file, so every implementation reads exactly the same double.
function dec(value, digits = 9) {
  let text = Number(value).toFixed(digits);
  if (text.includes(".")) text = text.replace(/0+$/, "").replace(/\.$/, "");
  return text === "-0" ? "0" : text;
}

const range = (first, last) => Array.from({ length: last - first + 1 }, (_, index) => first + index);
const pad = (number, width = 2) => String(number).padStart(width, "0");

/** One line of output per line of input, split at white space. */
function runTool(command, args, lines) {
  if (lines.length === 0) return [];
  const label = `${command} ${args.join(" ")}`;
  const result = spawnSync(command, args, {
    input: lines.join("\n") + "\n",
    encoding: "utf8",
    maxBuffer: 1 << 28,
    env: { ...process.env, PROJ_NETWORK: "OFF" },
  });
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  const output = result.stdout.replace(/\n$/, "").split("\n");
  const refused = output.findIndex((line) => line.trim() === "" || /ERROR|\*|inf|nan/i.test(line));
  if (refused >= 0) throw new Error(`${label}: "${lines[refused]}" gives "${output[refused]}"`);
  if (result.status !== 0 || output.length !== lines.length) {
    throw new Error(`${label}: exit ${result.status}, ${output.length} lines for ${lines.length}: ${result.stderr}`);
  }
  return output.map((line) => line.trim().split(/\s+/));
}

/** Runs `run(key, group)` once for each value of `keyOf` and puts the results on the rows. */
function runInGroups(rows, keyOf, run) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  for (const group of groups.values()) {
    run(group[0], group).forEach((result, index) => {
      group[index].result = result;
    });
  }
  return rows;
}

// ------------------------------------------------------------- grid factors

const UTM_SCALE = "0.9996";
const UPS_SCALE = "0.994";
const centralMeridian = (zone) => 6 * zone - 183;
const wrapLongitude = (longitude) => (longitude > 180 ? longitude - 360 : longitude < -180 ? longitude + 360 : longitude);

function standardPoints({ uniform, sphereLatitude }) {
  const points = [];
  const add = (id, latitude, longitude) => {
    const text = (value) => (typeof value === "string" ? value : dec(value));
    points.push({ id: `std-${id}`, latitude: text(latitude), longitude: text(longitude), zone: "" });
  };
  for (const zone of range(1, 60)) {
    for (const latitude of [-80, -33.5, 0, 48.25, 71.75]) {
      add(`meridian-${pad(zone)}-lat${latitude}`, latitude, centralMeridian(zone));
    }
    const edge = 6 * zone - 180;
    for (const [latitude, name] of [[-62.5, "s"], [41.25, "n"]]) {
      add(`edge-${pad(zone)}-${name}`, latitude, edge);
      add(`edge-${pad(zone)}-${name}-west`, latitude, edge - 1e-9);
      add(`edge-${pad(zone)}-${name}-east`, latitude, wrapLongitude(edge + 1e-9));
    }
    add(`equator-${pad(zone)}-west`, 0, centralMeridian(zone) - uniform(0, 3));
    add(`equator-${pad(zone)}-east`, 0, centralMeridian(zone) + uniform(0, 3));
  }
  for (const [name, latitude] of [["north", 1e-9], ["south", -1e-9], ["zero", "0"], ["negative-zero", "-0"]]) {
    for (const longitude of [-177.5, -0.5, 31.25, 180]) add(`equator-${name}-lon${longitude}`, latitude, longitude);
  }
  // Norway (32V) and Svalbard (31X, 33X, 35X, 37X), both sides of each limit.
  const sides = (value) => [value - 1e-9, value];
  for (const latitude of [...sides(56), 60, ...sides(64)]) {
    for (const longitude of [...sides(3), 5.999999999, 6, 9, ...sides(12)]) {
      add(`norway-lat${dec(latitude)}-lon${dec(longitude)}`, latitude, longitude);
    }
  }
  for (const latitude of [...sides(72), 76, 80, 84 - 1e-9]) {
    for (const longitude of [...sides(0), ...sides(9), 15, ...sides(21), 27, ...sides(33), ...sides(42)]) {
      add(`svalbard-lat${dec(latitude)}-lon${dec(longitude)}`, latitude, longitude);
    }
  }
  for (const latitude of [84 - 1e-9, 84, 84 + 1e-9, -80 + 1e-9, -80, -80 - 1e-9]) {
    for (const longitude of [-180, -96.125, 3, 5.5, 133, 180]) {
      add(`limit-lat${dec(latitude)}-lon${dec(longitude)}`, latitude, longitude);
    }
  }
  for (const latitude of [90, 90 - 1e-9, 89.9999, -90, -90 + 1e-9, -89.9999]) {
    for (const longitude of [0, 45, 90, 137.25, 180, -180, -179.999999999, -90, -12.5]) {
      add(`pole-lat${dec(latitude)}-lon${dec(longitude)}`, latitude, longitude);
    }
  }
  for (const index of range(0, 599)) add(`random-${pad(index, 4)}`, sphereLatitude(), uniform(-180, 180));
  for (const index of range(0, 99)) {
    add(`polar-n-${pad(index, 3)}`, sphereLatitude(84, 90), uniform(-180, 180));
    add(`polar-s-${pad(index, 3)}`, sphereLatitude(-90, -80), uniform(-180, 180));
  }
  return points;
}

/** Points of a zone from its grid: `x` from the central meridian, `y` from the equator. */
function gridPoints(rows) {
  runInGroups(rows, ({ zone }) => zone, ({ zone }, group) =>
    runTool(
      "TransverseMercatorProj",
      ["-r", "-l", String(centralMeridian(zone)), "-k", UTM_SCALE, "-p", "9"],
      group.map(({ x, y }) => `${x} ${y}`),
    ));
  return rows
    .map(({ id, zone, result }) => ({ id, zone, latitude: dec(result[0]), longitude: dec(wrapLongitude(Number(result[1]))) }))
    .filter(({ latitude }) => Number(latitude) >= -80 && Number(latitude) <= 84);
}

function forcedPoints({ uniform, integer, sphereLatitude }) {
  // 1 mm inside the 1 000 km wide UTM grid.
  const limits = [];
  for (const zone of [1, 14, 31, 32, 60]) {
    for (const [side, x] of [["west", -499999.999], ["east", 499999.999]]) {
      for (const kilometres of [0, 250, 1100, 2300, 3600, 4900, 6200, 7500, 8600, 8990, 9100, 9300, 9400, 9549]) {
        for (const [hemisphere, sign] of kilometres === 0 ? [["n", 1]] : [["n", 1], ["s", -1]]) {
          const id = `limit-${pad(zone)}-${side}-${hemisphere}${pad(kilometres, 4)}`;
          limits.push({ id, zone, x, y: sign * kilometres * 1000 });
        }
      }
    }
  }
  const random = range(0, 499).map((index) => {
    const x = dec(uniform(-499999, 499999), 3);
    return { id: `forced-${pad(index, 4)}`, zone: integer(1, 60), x, y: dec(uniform(-8880000, 9480000), 3) };
  });
  const points = [...gridPoints(limits), ...gridPoints(random)];

  for (const zone of range(1, 60)) {
    const meridian = centralMeridian(zone);
    points.push(
      { id: `zone-${pad(zone)}-meridian`, zone, latitude: dec(sphereLatitude(-80, 84)), longitude: dec(meridian) },
      { id: `zone-${pad(zone)}-equator`, zone, latitude: "0", longitude: dec(wrapLongitude(meridian + uniform(-4.4, 4.4))) },
      // In the neighbouring zone, 3 to 4.4 degrees from the central meridian.
      { id: `zone-${pad(zone)}-east`, zone, latitude: dec(sphereLatitude(-80, 84)), longitude: dec(wrapLongitude(meridian + uniform(3, 4.4))) },
      { id: `zone-${pad(zone)}-west`, zone, latitude: dec(sphereLatitude(-80, 84)), longitude: dec(wrapLongitude(meridian - uniform(3, 4.4))) },
    );
  }

  const ups = (id, latitude, longitude) =>
    points.push({ id: `ups-${id}`, zone: 0, latitude: dec(latitude), longitude: dec(longitude) });
  for (const [name, sign] of [["n", 1], ["s", -1]]) {
    for (const latitude of [60, 60 + 1e-9, 75, 80, 84, 90 - 1e-9, 90]) {
      for (const longitude of [0, 101.5, -180]) {
        ups(`${name}-lat${dec(latitude)}-lon${longitude}`, sign * latitude, longitude);
      }
    }
    for (const index of range(0, 59)) {
      ups(`${name}-${pad(index)}`, sign * sphereLatitude(60, 90), uniform(-180, 180));
    }
  }
  return points;
}

function gridFactors() {
  const random = randomSource(0x6f1d5ca1);
  const coordinates = ({ latitude, longitude }) => `${latitude} ${longitude}`;

  const standard = standardPoints(random);
  const lines = standard.map(coordinates);
  const zones = runTool("GeoConvert", ["-s", "-u", "-p", "0"], lines).map(([zone]) => /^(\d*)([ns])$/.exec(zone));
  const factors = runTool("GeoConvert", ["-s", "-c", "-p", "9"], lines);
  const rows = standard.map((point, index) => [
    point, Number(zones[index][1]), zones[index][2].toUpperCase(), ...factors[index],
  ]);

  // The projection tools print easting and northing first, then the same two.
  const forced = runInGroups(
    forcedPoints(random),
    ({ zone, latitude }) => (zone === 0 ? latitude.startsWith("-") : zone),
    ({ zone, latitude }, group) => {
      const pole = latitude.startsWith("-") ? "-90" : "90";
      return zone === 0
        ? runTool("ConicProj", ["-c", pole, pole, "-l", "0", "-k", UPS_SCALE, "-p", "9"], group.map(coordinates))
        : runTool(
          "TransverseMercatorProj",
          ["-l", String(centralMeridian(zone)), "-k", UTM_SCALE, "-p", "9"],
          group.map(coordinates),
        );
    },
  );
  for (const { result, ...point } of forced) {
    if (point.zone !== 0 && Math.abs(Number(result[0])) > 500000) throw new Error(`${point.id}: outside the UTM grid`);
    rows.push([point, point.zone, point.latitude.startsWith("-") ? "S" : "N", result[2], result[3]]);
  }
  return {
    header: [
      "id", "latitude", "longitude", "zone", "expected_zone", "expected_hemisphere",
      "expected_convergence_degrees", "expected_scale", "tolerance_convergence_degrees", "tolerance_scale",
    ],
    rows: rows.map(([{ id, latitude, longitude, zone }, ...expected]) => [
      id, latitude, longitude, zone, ...expected, "1e-11", "1e-13",
    ]),
    source:
      "GeoConvert -s -c -p 9 (standard zones and UPS); TransverseMercatorProj -l LON0 -k 0.9996 -p 9 (forced zone 1 to 60); " +
      "ConicProj -c LAT LAT -l 0 -k 0.994 -p 9 with LAT 90 or -90 (forced zone 0)",
  };
}

// -------------------------------------------------------------- local frame

const LOWEST = -500;
const HIGHEST = 100000;
const FARTHEST = 999999;

function frameOrigins({ uniform, sphereLatitude }) {
  const named = [
    ["north-pole-a", 90, 0, 0], ["north-pole-b", 90, 45, 2850.25], ["north-pole-c", 90, -120, HIGHEST],
    ["north-pole-d", 90, 180, LOWEST], ["south-pole-a", -90, 0, 2835], ["south-pole-b", -90, 90, LOWEST],
    ["south-pole-c", -90, -33.5, HIGHEST], ["south-pole-d", -90, -180, 0],
    ["near-north-pole", 89.999999, 10, 0], ["near-south-pole", -89.9999, -170, 2800],
    ["date-line-a", 0, 180, 0], ["date-line-b", 12.5, 180, HIGHEST], ["date-line-c", -45, -180, LOWEST],
    ["date-line-d", -17.25, 179.999999999, 120.5], ["date-line-e", 65, -179.999999999, 0],
    ["date-line-f", 51.5, 179.5, 35000], ["date-line-g", -80, -180, 3000],
    ["equator-a", 0, 0, 0], ["equator-b", 0, 90, LOWEST], ["equator-c", 0, -90, HIGHEST],
    ["equator-d", 0, -45.5, 12000], ["equator-e", 0, 33.123456789, 850.125],
    ["meridian-a", 45, 0, 0], ["meridian-b", -45, 90, 0], ["meridian-c", 39.925, -90, 890],
  ].map(([name, latitude, longitude, height]) => ({ name, latitude, longitude, height }));
  const random = range(0, 34).map((index) => ({
    name: `origin-${pad(index)}`,
    latitude: sphereLatitude(),
    longitude: uniform(-180, 180),
    height: index % 3 === 0 ? uniform(LOWEST, HIGHEST) : uniform(LOWEST, 5000),
  }));
  return [...named, ...random].map(({ name, latitude, longitude, height }) => ({
    name, latitude: dec(latitude), longitude: dec(longitude), height: dec(height, 4),
  }));
}

/** Points at a given distance along the ellipsoid, near the ground or high above it. */
function targetsAround(origin, count, prefix, { uniform, logUniform }) {
  const distances = range(0, count - 1).map((index) => (index < count - 2 ? logUniform(1, 1e6) : uniform(9.1e5, 9.8e5)));
  const ends = runTool("GeodSolve", ["-p", "9"], distances.map((distance) =>
    `${origin.latitude} ${origin.longitude} ${dec(uniform(-180, 180))} ${dec(distance, 4)}`));
  return ends.map(([latitude, longitude], index) => {
    const distance = distances[index];
    const base = Number(origin.height);
    const [low, high] = distance < 1000 ? [base - distance, base + distance] : [LOWEST, index % 2 ? HIGHEST : 5000];
    const height = uniform(Math.max(low, LOWEST), Math.min(high, HIGHEST));
    return { id: `${prefix}-${pad(index)}`, latitude: dec(latitude, 12), longitude: dec(longitude, 12), height: dec(height, 4) };
  });
}

function localFrame() {
  const random = randomSource(0x10ca1f2a);
  const { uniform } = random;
  const rows = [];
  for (const origin of frameOrigins(random)) {
    const frame = ["-l", origin.latitude, origin.longitude, origin.height, "-p", "9"];
    const origins = [origin.latitude, origin.longitude, origin.height];
    const toEnu = (points) =>
      runTool("CartConvert", frame, points.map((point) => `${point.latitude} ${point.longitude} ${point.height}`))
        .map((enu, index) => ({ ...points[index], enu }))
        .filter(({ enu }) => Math.hypot(...enu.map(Number)) <= FARTHEST);

    const base = Number(origin.height);
    const above = (height) => ({ latitude: origin.latitude, longitude: origin.longitude, height: dec(height, 4) });
    const forward = [
      { id: "same-point", ...above(base) },
      { id: "vertical-high", ...above(base < 50000 ? HIGHEST : base - 1) },
      { id: "vertical-low", ...above(base > LOWEST ? LOWEST : base + 1) },
      ...targetsAround(origin, 14, "point", random),
    ];
    if (Math.abs(Number(origin.latitude)) > 82) {
      const pole = Number(origin.latitude) > 0 ? "90" : "-90";
      forward.push({ id: "to-pole", latitude: pole, longitude: "77", height: dec(uniform(0, 5000), 4) });
    }
    for (const { id, latitude, longitude, height, enu } of toEnu(forward)) {
      rows.push([
        `${origin.name}-forward-${id}`, "forward", ...origins, latitude, longitude, height, "", "", "", ...enu, "", "", "",
      ]);
    }

    // Grid values with whole millimetres, as somebody would write them.
    const inverse = toEnu(targetsAround(origin, 11, "point", random))
      .map(({ id, enu }) => ({ id, enu: enu.map((value) => dec(value, 3)) }));
    const step = dec(random.logUniform(1, 3e5), 3);
    const up = dec(base < 50000 ? uniform(1, 50000) : -uniform(1, 50000), 3);
    inverse.push(
      { id: "same-point", enu: ["0", "0", "0"] },
      { id: "east", enu: [step, "0", "0"] },
      { id: "west", enu: [`-${step}`, "0", "0"] },
      { id: "north", enu: ["0", step, "0"] },
      { id: "south", enu: ["0", `-${step}`, "0"] },
      { id: "up", enu: ["0", "0", up] },
    );
    const back = runTool("CartConvert", ["-r", ...frame], inverse.map(({ enu }) => enu.join(" ")));
    inverse.forEach(({ id, enu }, index) => {
      rows.push([
        `${origin.name}-inverse-${id}`, "inverse", ...origins, "", "", "", ...enu, "", "", "", ...back[index],
      ]);
    });
  }
  return {
    header: [
      "id", "direction", "origin_latitude", "origin_longitude", "origin_height",
      "latitude", "longitude", "height", "east", "north", "up",
      "expected_east", "expected_north", "expected_up", "expected_latitude", "expected_longitude", "expected_height",
      "tolerance_metres",
    ],
    rows: rows.map((row) => [...row, "1e-8"]),
    source:
      "CartConvert -l LAT0 LON0 H0 -p 9 (forward: lat lon h -> east north up) and " +
      "CartConvert -r -l LAT0 LON0 H0 -p 9 (inverse); far points placed with GeodSolve -p 9",
  };
}

// ------------------------------------------------------------- Turkiye, TM

function readCatalogue() {
  const [header, ...lines] = readFileSync(path.join(CONTRACTS, "turkiye-crs.csv"), "utf8").trim().split("\n");
  const columns = header.split(",");
  return lines.map((line) => {
    const cells = line.split(",");
    return Object.fromEntries(columns.map((column, index) => [column, cells[index]]));
  });
}

const boxOf = ({ west, south, east, north }) => ({ west: +west, south: +south, east: +east, north: +north });

function turkiyeTm() {
  const { uniform } = randomSource(0x7a12c0de);
  const catalogue = readCatalogue();
  const area = boxOf(catalogue.find(({ code }) => code === "EPSG:5252"));
  const rows = [];
  for (const crs of catalogue.filter(({ kind }) => kind === "projected")) {
    const own = boxOf(crs);
    const zone = {
      west: Math.max(own.west, area.west), south: Math.max(own.south, area.south),
      east: Math.min(own.east, area.east), north: Math.min(own.north, area.north),
    };
    const meridian = Number(crs.central_meridian);
    const middle = { latitude: (area.south + area.north) / 2, longitude: (area.west + area.east) / 2 };
    // `inset` keeps the inverse rows off the limit, where rounding would decide.
    const points = (inset) => {
      const [west, south] = [area.west + inset, area.south + inset];
      const [east, north] = [area.east - inset, area.north - inset];
      const inside = (name, count, box) => range(0, count - 1).map((index) =>
        [`${name}-${pad(index)}`, uniform(box.south, box.north), uniform(box.west, box.east)]);
      return [
        ["corner-sw", south, west], ["corner-se", south, east], ["corner-nw", north, west], ["corner-ne", north, east],
        ["edge-s", south, middle.longitude], ["edge-n", north, middle.longitude],
        ["edge-w", middle.latitude, west], ["edge-e", middle.latitude, east],
        ...(meridian < area.east
          ? [36, 38.5, 41, north].map((latitude) => [`meridian-lat${dec(latitude)}`, latitude, meridian])
          : []),
        ...inside("zone", meridian < area.east ? 24 : 28, zone),
        ...inside("area", 28, area),
      ].map(([id, latitude, longitude]) => ({ id, latitude: dec(latitude), longitude: dec(longitude) }));
    };
    const northingFirst = crs.axes === "northing easting";
    const swap = ([first, second]) => (northingFirst ? [first, second] : [second, first]);
    // cs2cs takes and gives the axes in EPSG's order: latitude first for the
    // geographic codes, northing first for TM, easting first for UTM.
    const toGrid = (list) =>
      runTool("cs2cs", [crs.base, crs.code, "-f", "%.9f"], list.map(({ latitude, longitude }) => `${latitude} ${longitude}`)).map(swap);
    const number = crs.code.slice(5);

    // An easting that starts with the zone number belongs to that zone only, so
    // these codes end 500 km from the central meridian.
    const zoneNumber = Math.floor(Number(crs.false_easting) / 1e6);
    const ownNumber = ([, easting]) => zoneNumber === 0 || Math.floor(Number(easting) / 1e6) === zoneNumber;

    const forward = points(0);
    toGrid(forward).forEach((grid, index) => {
      if (!ownNumber(grid)) return;
      const { id, latitude, longitude } = forward[index];
      rows.push([`${number}-forward-${id}`, "forward", crs.code, latitude, longitude, "", "", ...grid, "", ""]);
    });

    let inverse = points(1e-6);
    const all = toGrid(inverse);
    inverse = inverse.filter((_, index) => ownNumber(all[index]));
    const grids = all.filter(ownNumber).map((grid) => grid.map((value) => dec(value, 3)));
    const back = runTool("cs2cs", [crs.code, crs.base, "-f", "%.14f"], grids.map((grid) => swap(grid).join(" ")));
    back.forEach(([latitude, longitude], index) => {
      rows.push([
        `${number}-inverse-${inverse[index].id}`, "inverse", crs.code, "", "", ...grids[index], "", "", latitude, longitude,
      ]);
    });
  }
  return {
    header: [
      "id", "direction", "crs", "latitude", "longitude", "northing", "easting",
      "expected_northing", "expected_easting", "expected_latitude", "expected_longitude", "tolerance_metres",
    ],
    rows: rows.map((row) => [...row, "1e-8"]),
    source:
      "cs2cs BASE CODE -f %.9f (forward) and cs2cs CODE BASE -f %.14f (inverse), PROJ 9.9.0, EPSG dataset v13.102; " +
      "codes and base CRS from contracts/turkiye-crs.csv",
  };
}

// ------------------------------------------------ WGS 84: UTM, UPS and ECEF

function wgs84Proj() {
  const { uniform, sphereLatitude } = randomSource(0x3f5a84c1);
  const { west, south, east, north } = boxOf(readCatalogue().find(({ code }) => code === "EPSG:5252"));
  const utm = (latitude, longitude) => 32601 + (latitude < 0 ? 100 : 0) + Math.floor((longitude + 180) / 6);
  const inTurkiye = () => [uniform(south, north), uniform(west, east)];
  const points = [];
  const add = (group, count, make) => {
    for (const index of range(0, count - 1)) {
      const { code, latitude, longitude, height } = make();
      points.push({
        id: `${group}-${pad(index, 3)}`,
        crs: `EPSG:${code}`,
        latitude: dec(latitude),
        longitude: dec(longitude),
        height: height === undefined ? "" : dec(height, 4),
      });
    }
  };
  const inZone = ([latitude, longitude]) => ({ code: utm(latitude, longitude), latitude, longitude });
  add("utm-turkiye", 300, () => inZone(inTurkiye()));
  add("utm-world", 200, () => inZone([sphereLatitude(-80, 84), uniform(-180, 180)]));
  add("ups-north", 50, () => ({ code: 5041, latitude: sphereLatitude(84, 90), longitude: uniform(-180, 180) }));
  add("ups-south", 50, () => ({ code: 5042, latitude: sphereLatitude(-90, -80), longitude: uniform(-180, 180) }));
  add("ecef-turkiye", 100, () => {
    const [latitude, longitude] = inTurkiye();
    return { code: 4978, latitude, longitude, height: uniform(LOWEST, 6000) };
  });
  add("ecef-world", 100, () => ({
    code: 4978, latitude: sphereLatitude(), longitude: uniform(-180, 180), height: uniform(LOWEST, HIGHEST),
  }));

  // Only PROJ's forward direction, which is good to 4 nm. Both cores also take
  // the rows backwards: PROJ's own inverse is off by up to 60 nm for UPS at
  // 80 degrees south, and by 0.1 mm for ECEF at a height of 100 km.
  runInGroups(points, ({ crs }) => crs, ({ crs }, group) =>
    runTool(
      "cs2cs",
      [crs === "EPSG:4978" ? "EPSG:4979" : "EPSG:4326", crs, "-f", "%.9f"],
      group.map(({ latitude, longitude, height }) => `${latitude} ${longitude} ${height}`.trim()),
    ));
  return {
    header: ["id", "crs", "latitude", "longitude", "height", "x", "y", "z", "tolerance_metres"],
    // The third number for a projected CRS is the height, always 0 here.
    rows: points.map(({ id, crs, latitude, longitude, height, result: [x, y, z] }) =>
      [id, crs, latitude, longitude, height, x, y, crs === "EPSG:4978" ? z : "", "1e-8"]),
    source:
      "cs2cs EPSG:4326 CODE -f %.9f (UTM 326xx and 327xx, UPS 5041 and 5042; x is the easting, y the northing) and " +
      "cs2cs EPSG:4979 EPSG:4978 -f %.9f, PROJ 9.9.0, EPSG dataset v13.102",
  };
}

// --------------------------------------------------------------------- main

const FILES = {
  "grid-factors.csv": gridFactors, "local-frame.csv": localFrame, "turkiye-tm.csv": turkiyeTm, "wgs84-proj.csv": wgs84Proj,
};

function textOf(name, { header, rows }) {
  for (const row of rows) {
    if (row.length !== header.length || row.some((cell) => String(cell).includes(","))) {
      throw new Error(`${name}: bad row ${row}`);
    }
  }
  return [header, ...rows].map((row) => row.join(",")).join("\n") + "\n";
}

try {
  const { values, positionals } = parseArgs({ options: { check: { type: "boolean" } }, allowPositionals: true });
  requireToolVersions(["GeoConvert", "TransverseMercatorProj", "ConicProj", "CartConvert", "GeodSolve", "cs2cs"]);
  const names = positionals.length > 0 ? positionals.map((file) => path.basename(file)) : Object.keys(FILES);
  for (const name of names) {
    if (!FILES[name]) throw new Error(`${name} is not one of ${Object.keys(FILES).join(", ")}`);
    const made = FILES[name]();
    const text = textOf(name, made);
    const file = path.join(VECTOR_DIR, name);
    if (!values.check) {
      writeFileSync(file, text);
      const [{ rows, sha256 }] = updateManifest(VECTOR_DIR, [name], made.source);
      console.log(`${name}: ${rows} rows, ${sha256}`);
    } else if (readFileSync(file, "utf8") === text) {
      console.log(`${name}: ${made.rows.length} rows, equal to the tools`);
    } else {
      throw new Error(`${name} differs from the tools; run generate-projection-vectors.mjs and look at the diff`);
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
