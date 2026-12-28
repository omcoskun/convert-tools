#!/usr/bin/env node
// Measures how long the public JavaScript functions take.
//
//   node contracts/tools/benchmark.mjs [--json] [--only TEXT] [--rounds 7]
//                                      [--against DIR]
//
// Prints one row per operation: million calls a second and microseconds a
// call, the median of the rounds. `--only` keeps the operations whose name
// contains TEXT. `--against` names the root of another checkout of this
// repository, for example an unpacked `git archive v1.2.0`; each round then
// measures both, one after the other in the same process, and the last column
// is its time divided by the time here: 2.00x means that this checkout is twice
// as fast. "-" stands for a call that the other checkout does not know.
//
// It only measures: there is no time limit and nothing fails for being slow.
// The numbers move by 10 to 25 % with the load of the machine; compare ratios,
// not runs. The loop around the calls costs a few nanoseconds a call.
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const USAGE =
  "usage: node contracts/tools/benchmark.mjs [--json] [--only TEXT] [--rounds 7] [--against DIR]";
const SAMPLE_MILLISECONDS = 20;
const POOL = 1024; // inputs of each kind; a power of two, see `take`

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

const random = mulberry32(2026);
const uniform = (minimum, maximum) => minimum + random() * (maximum - minimum);
const pool = (create) => Array.from({ length: POOL }, create);
const take = (list, index) => list[index & (POOL - 1)];

const POINTS = pool(() => ({ latitude: uniform(-79, 83), longitude: uniform(-180, 180) }));
const ZONE_36 = pool(() => ({ crs: "EPSG:4326", latitude: uniform(1, 83), longitude: uniform(30, 36) }));
const TURKIYE = pool(() => ({ crs: "EPSG:4326", latitude: uniform(36, 42), longitude: uniform(26, 44) }));
const HEIGHTS = pool(() => ({ latitude: uniform(-90, 90), longitude: uniform(-180, 180), height: uniform(0, 9000) }));
const ORIGIN = { latitude: 39.933365, longitude: 32.859742, height: 938.25 };
const CAYLEY = { ellipsoid: { a: Math.SQRT2, b: 1, c: Math.SQRT1_2 } };
const ANGLES = pool(() => ({ beta: uniform(-89, 89), omega: uniform(-179, 179) }));

/**
 * Each operation gets the functions of one checkout, prepares its inputs with
 * them and returns the call to measure. `calls` is there when one call does the
 * work of many.
 */
const OPERATIONS = {
  "utmUpsForward(latitude, longitude)": ({ utmUpsForward }) => (index) => {
    const { latitude, longitude } = take(POINTS, index);
    return utmUpsForward(latitude, longitude);
  },
  "utmUpsForward(point)": ({ utmUpsForward }) => (index) => utmUpsForward(take(POINTS, index)),
  utmUpsInverse: ({ utmUpsForward, utmUpsInverse }) => {
    const grids = POINTS.map(({ latitude, longitude }) => utmUpsForward(latitude, longitude));
    return (index) => {
      const { zone, north, easting, northing } = take(grids, index);
      return utmUpsInverse(zone, north, easting, northing);
    };
  },
  gridFactors: ({ gridFactors }) => (index) => gridFactors(take(POINTS, index)),
  "encodeMgrs(latitude, longitude)": ({ encodeMgrs }) => (index) => {
    const { latitude, longitude } = take(POINTS, index);
    return encodeMgrs(latitude, longitude);
  },
  "encodeMgrs(point)": ({ encodeMgrs }) => (index) => encodeMgrs(take(POINTS, index)),
  decodeMgrs: ({ encodeMgrs, decodeMgrs }) => {
    const codes = POINTS.map(({ latitude, longitude }) => encodeMgrs(latitude, longitude));
    return (index) => decodeMgrs(take(codes, index));
  },
  encodeGars: ({ encodeGars }) => (index) => {
    const { latitude, longitude } = take(POINTS, index);
    return encodeGars(longitude, latitude);
  },
  decodeGars: ({ encodeGars, decodeGars }) => {
    const codes = POINTS.map(({ latitude, longitude }) => encodeGars(longitude, latitude));
    return (index) => decodeGars(take(codes, index));
  },
  encodeGeoref: ({ encodeGeoref }) => (index) => {
    const { latitude, longitude } = take(POINTS, index);
    return encodeGeoref(longitude, latitude);
  },
  decodeGeoref: ({ encodeGeoref, decodeGeoref }) => {
    const codes = POINTS.map(({ latitude, longitude }) => encodeGeoref(longitude, latitude));
    return (index) => decodeGeoref(take(codes, index));
  },
  formatDms: ({ formatDms }) => (index) => formatDms(take(POINTS, index).latitude, "latitude"),
  formatDdm: ({ formatDdm }) => (index) => formatDdm(take(POINTS, index).latitude, "latitude"),
  formatNmea: ({ formatNmea }) => (index) => formatNmea(take(POINTS, index).latitude, "latitude"),
  parseNmea: ({ formatNmea, parseNmea }) => {
    const fields = POINTS.map(({ latitude }) => formatNmea(latitude, "latitude"));
    return (index) => parseNmea(take(fields, index), "latitude");
  },
  fromDms: ({ formatDms, fromDms }) => {
    const pairs = POINTS.map(({ latitude, longitude }) => [
      formatDms(latitude, "latitude"), formatDms(longitude, "longitude"),
    ]);
    return (index) => {
      const [latitude, longitude] = take(pairs, index);
      return fromDms(latitude, longitude);
    };
  },
  coordinateResults: ({ coordinateResults }) => (index) => coordinateResults(take(POINTS, index)),
  geodeticToEcef: ({ geodeticToEcef }) => (index) => {
    const { latitude, longitude, height } = take(HEIGHTS, index);
    return geodeticToEcef(latitude, longitude, height);
  },
  ecefToGeodetic: ({ geodeticToEcef, ecefToGeodetic }) => {
    const positions = HEIGHTS.map(({ latitude, longitude, height }) => geodeticToEcef(latitude, longitude, height));
    return (index) => {
      const { x, y, z } = take(positions, index);
      return ecefToGeodetic(x, y, z);
    };
  },
  "transformCrs, WGS 84 to UTM": ({ transformCrs }) => (index) => {
    const { latitude, longitude } = take(ZONE_36, index);
    return transformCrs("EPSG:4326", "EPSG:32636", longitude, latitude);
  },
  "transformCrs, WGS 84 to Web Mercator": ({ transformCrs }) => (index) => {
    const { latitude, longitude } = take(ZONE_36, index);
    return transformCrs("EPSG:4326", "EPSG:3857", longitude, latitude);
  },
  "transformPoint, WGS 84 to UTM": ({ transformPoint }) => (index) =>
    transformPoint(take(ZONE_36, index), "EPSG:32636"),
  "transformPoint, UTM to WGS 84": ({ transformPoint }) => {
    const points = ZONE_36.map((point) => transformPoint(point, "EPSG:32636"));
    return (index) => transformPoint(take(points, index), "EPSG:4326");
  },
  "transformPoint, 3D to ECEF": ({ transformPoint }) => {
    const points = HEIGHTS.map((point) => ({ crs: "EPSG:4979", ...point }));
    return (index) => transformPoint(take(points, index), "EPSG:4978");
  },
  getCrs: ({ getCrs, SUPPORTED_CRS_CODES }) => (index) => getCrs(SUPPORTED_CRS_CODES[index % 126]),
  createLocalFrame: ({ createLocalFrame }) => (index) => createLocalFrame(take(HEIGHTS, index)),
  toEnu: ({ createLocalFrame }) => {
    const { toEnu } = createLocalFrame(ORIGIN);
    return (index) => toEnu(take(HEIGHTS, index));
  },
  fromEnu: ({ createLocalFrame }) => {
    const { toEnu, fromEnu } = createLocalFrame(ORIGIN);
    const positions = HEIGHTS.map((point) => toEnu(point));
    return (index) => fromEnu(take(positions, index));
  },
  "transformTurkiyePoint, WGS 84 to 3-degree zone": ({ transformTurkiyePoint }) => (index) =>
    transformTurkiyePoint(take(TURKIYE, index), "EPSG:5255"),
  "transformTurkiyePoint, zone to zone": ({ transformTurkiyePoint }) => {
    const points = TURKIYE.map((point) => transformTurkiyePoint(point, "EPSG:5255"));
    return (index) => transformTurkiyePoint(take(points, index), "EPSG:5256");
  },
  inverseGeodesic: ({ inverseGeodesic }) => (index) => inverseGeodesic(take(POINTS, index), take(POINTS, index + 1)),
  directGeodesic: ({ directGeodesic }) => (index) => {
    const { longitude } = take(POINTS, index + 1);
    return directGeodesic(take(POINTS, index), longitude, 1000000);
  },
  "measureGeodesicPolyline, 1024 points": ({ measureGeodesicPolyline }) => () => measureGeodesicPolyline(POINTS),
  "sampleGeodesicPath, 400 segments": ({ sampleGeodesicPath }) => (index) =>
    sampleGeodesicPath(take(POINTS, index), take(POINTS, index + 1), { maxSegmentMetres: 1, maxPoints: 401 }),
  "convertLength, text": ({ convertLength }) => {
    const texts = HEIGHTS.map(({ height }) => height.toFixed(3));
    return (index) => convertLength(take(texts, index), "foot", "metre");
  },
  "convertLength, number": ({ convertLength }) => (index) => convertLength(index, "foot", "metre"),
  cartesianToTriaxial: ({ triaxialToCartesian, cartesianToTriaxial }) => {
    const positions = ANGLES.map((angles) => triaxialToCartesian(angles, CAYLEY));
    return (index) => cartesianToTriaxial(take(positions, index), CAYLEY);
  },
  directTriaxialGeodesic: ({ directTriaxialGeodesic }) => (index) =>
    directTriaxialGeodesic(take(ANGLES, index), take(ANGLES, index + 1).omega, 2, CAYLEY),
  inverseTriaxialGeodesic: ({ inverseTriaxialGeodesic }) => (index) =>
    inverseTriaxialGeodesic(take(ANGLES, index), take(ANGLES, index + 1), CAYLEY),
};

/** The public functions of the checkout at `root`, in one object. */
async function functionsOf(root) {
  const source = resolve(root, "packages/core-js/src");
  const core = await import(pathToFileURL(resolve(source, "index.js")));
  // Version 1.2.0 and older have no Türkiye module.
  const turkiye = await import(pathToFileURL(resolve(source, "turkiye/index.js"))).catch((error) => {
    if (error.code === "ERR_MODULE_NOT_FOUND") return {};
    throw error;
  });
  return { ...core, ...turkiye };
}

/**
 * The call prepared with another checkout, or null when it does not work there:
 * older versions lack some functions and some forms of a call.
 */
function prepareOther(create, functions) {
  try {
    const call = create(functions);
    call(0);
    return call;
  } catch {
    return null;
  }
}

function timeOf(call, calls) {
  let result;
  const started = performance.now();
  for (let index = 0; index < calls; index += 1) result = call(index);
  const elapsed = performance.now() - started;
  // Reading the result here keeps the calls from being optimised away.
  if (result === undefined) throw new Error("The operation returned nothing.");
  return elapsed;
}

/** Calls that take about SAMPLE_MILLISECONDS; finding them warms the code up. */
function callsPerSample(call) {
  let calls = 1;
  let elapsed = timeOf(call, calls);
  while (elapsed < SAMPLE_MILLISECONDS) {
    calls *= 2;
    elapsed = timeOf(call, calls);
  }
  return Math.max(1, Math.round((calls * SAMPLE_MILLISECONDS) / elapsed));
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Microseconds a call here, and the ratio to the other checkout if it has it. */
function measure(name, call, otherCall, rounds) {
  const calls = callsPerSample(call);
  if (otherCall) callsPerSample(otherCall);
  const timeOther = () => (otherCall ? timeOf(otherCall, calls) : NaN);
  const times = [];
  const ratios = [];
  for (let round = 0; round < rounds; round += 1) {
    // The one that runs first changes from round to round.
    const otherFirst = round % 2 === 1;
    const before = otherFirst ? timeOther() : NaN;
    const time = timeOf(call, calls);
    const otherTime = otherFirst ? before : timeOther();
    times.push(time);
    ratios.push(otherTime / time);
  }
  const microseconds = (median(times) * 1000) / calls;
  return {
    operation: name,
    microseconds,
    millionPerSecond: 1 / microseconds,
    ...(otherCall === undefined ? {} : { ratio: otherCall ? median(ratios) : null }),
  };
}

function parseArguments(argv) {
  const options = { json: false, only: "", rounds: 7, against: null };
  for (let k = 0; k < argv.length; k += 1) {
    const name = argv[k];
    if (name === "--json") {
      options.json = true;
    } else if (["--only", "--rounds", "--against"].includes(name) && k + 1 < argv.length) {
      k += 1;
      options[name.slice(2)] = name === "--rounds" ? Number(argv[k]) : argv[k];
    } else {
      return null;
    }
  }
  return Number.isInteger(options.rounds) && options.rounds > 0 ? options : null;
}

function textOf(row, width, compared) {
  const ratio = !compared ? "" : `  ${(row.ratio === null ? "-" : `${row.ratio.toFixed(2)}x`).padStart(9)}`;
  return `${row.operation.padEnd(width)}  ${row.millionPerSecond.toPrecision(3).padStart(9)}  ` +
    `${row.microseconds.toPrecision(3).padStart(9)}${ratio}`;
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options === null) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const names = Object.keys(OPERATIONS).filter((name) => name.includes(options.only));
  if (names.length === 0) {
    console.error(`No operation has "${options.only}" in its name.`);
    process.exitCode = 2;
    return;
  }
  const here = await functionsOf(fileURLToPath(new URL("../..", import.meta.url)));
  const compared = options.against !== null;
  const other = compared ? await functionsOf(options.against) : null;

  const width = Math.max(...names.map((name) => name.length));
  if (!options.json) {
    console.log(`${"operation".padEnd(width)}  ${"M calls/s".padStart(9)}  ${"us/call".padStart(9)}${compared ? "  that/this" : ""}`);
  }
  const rows = [];
  for (const name of names) {
    const row = measure(
      name,
      OPERATIONS[name](here),
      compared ? prepareOther(OPERATIONS[name], other) : undefined,
      options.rounds,
    );
    rows.push(row);
    if (!options.json) console.log(textOf(row, width, compared));
  }
  if (options.json) console.log(JSON.stringify(rows, null, 2));
}

await main();
