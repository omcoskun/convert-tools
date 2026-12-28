// Compares the JavaScript and Java cores on random and damaged input: the same
// text must give the same value, the same output text, or the same error code.
//
//   npm run test:parity                      40,000 calls, fixed seed, then the
//                                            catalogues and every pair of units
//                                            and of systems of Türkiye
//   npm run test:parity -- --count 500000 --seed 7
//   npm run test:parity -- --geoconvert      also compare angle texts, accepted
//                                            or not, with GeoConvert
//
// Objects with missing, surplus or mistyped fields exist in JavaScript only;
// they are checked against what the documents promise instead.
//
// Needs a JDK (javac and java on the PATH). Generated input only.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import * as core from "../../packages/core-js/src/index.js";
import * as turkiye from "../../packages/core-js/src/turkiye/index.js";
import { printToolVersions } from "./lib/tool-versions.mjs";

const { values: options } = parseArgs({
  options: {
    count: { type: "string", default: "40000" },
    seed: { type: "string", default: "20261227" },
    geoconvert: { type: "boolean", default: false },
  },
});
const COUNT = Number(options.count);
const SEED = Number(options.seed);
if (!Number.isSafeInteger(COUNT) || COUNT < 1 || !Number.isSafeInteger(SEED)) {
  throw new Error("--count and --seed must be whole numbers");
}

// ---------------------------------------------------------------- generator

let state = SEED >>> 0;
/** mulberry32: small, seeded and the same on every machine. */
function random() {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const chance = (p) => random() < p;
const integer = (low, high) => low + Math.floor(random() * (high - low + 1));
const between = (low, high) => low + random() * (high - low);
const pick = (list) => list[Math.floor(random() * list.length)];

const SPACES = [" ", " ", " ", "\t", "\u00a0", "\u2009", "\u202f", "\ufeff", "\u0085", "\u200b"];
const JUNK = [..."0123456789", ..."+-.,:;'\"°º′″’dDmMsSnNeEwWxXiIoO_/", "\u017f", "\u0131", "\u0130", "\u0661", "\u0000", ...SPACES];

/** Deletes, doubles, replaces, swaps or inserts one to three characters. */
function damage(text, probability = 0.3) {
  if (!chance(probability)) return text;
  const characters = [...text];
  for (let n = integer(1, 3); n > 0; n -= 1) {
    const at = integer(0, characters.length);
    switch (integer(0, 4)) {
      case 0: characters.splice(at, 1); break;
      case 1: characters.splice(at, 0, characters[at] ?? pick(JUNK)); break;
      case 2: characters.splice(at, 1, pick(JUNK)); break;
      case 3: characters.splice(at, 2, characters[at + 1] ?? "", characters[at] ?? ""); break;
      default: characters.splice(at, 0, pick(JUNK));
    }
  }
  return characters.join("");
}

const space = (p = 0.15) => (chance(p) ? pick(SPACES) : "");

function decimal(value, digits = integer(0, 12)) {
  let text = value.toFixed(digits);
  if (chance(0.1)) text = text.replace(".", ",");
  if (chance(0.05)) text = value.toExponential(integer(0, 12));
  if (chance(0.05)) text = text.replace(/^(-?)0\./, "$1.");
  if (chance(0.03)) text += ".";
  // Thousands commas: refused in metres, where 500,000 could also be 500.
  if (chance(0.02) && Math.abs(value) < 1e9) text = Math.round(value).toLocaleString("en-US");
  if (chance(0.03)) text = text.replace(/(\d)(?=(\d{3})+(?!\d))/g, `$1${pick([",", " ", "."])}`);
  return damage(space() + text + space(), 0.12);
}

function angle(latitude) {
  const limit = latitude ? 91 : 181;
  const parts = [String(integer(0, limit))];
  const last = integer(0, 2);
  for (let index = 1; index <= last; index += 1) parts.push(String(integer(0, chance(0.05) ? 75 : 59)));
  if (chance(0.6)) parts[last] += `.${String(integer(0, 999999)).slice(0, integer(1, 6))}`;
  if (chance(0.03)) parts[integer(0, last)] = "60";
  const marks = pick([
    ["°", "'", '"'], ["°", "′", "″"], ["°", "’", "”"], ["˚", "´", "´´"], ["*", "`", "“"], ["d", "'", '"'], ["º", "’", "''"], ["D", "m", '"'], [":", ":", ""], [" ", " ", ""], ["d", "m", ""], ["°", "'", ""], ["", "", ""],
  ]);
  let body = "";
  parts.forEach((part, index) => {
    if (index > 0 && chance(0.04)) return;
    body += part + space(0.08) + (index === last && chance(0.3) ? "" : marks[index]) + space();
  });
  const letter = pick(latitude ? ["N", "S", "n", "s", "S"] : ["E", "W", "e", "w", "W"]);
  const style = random();
  if (style < 0.45) body += letter;
  else if (style < 0.6) body = letter + space() + body;
  else if (style < 0.75) body = pick(["-", "+", "-", "−", "–"]) + body;
  else if (style < 0.8) body = pick(["-", "+"]) + body + letter;
  return damage(space() + body + space());
}

function nmea(latitude) {
  const degrees = String(integer(0, latitude ? 90 : 180)).padStart(latitude ? 2 : 3, "0");
  const minutes = String(integer(0, 60)).padStart(2, "0");
  const fraction = chance(0.8) ? `.${String(integer(0, 99999)).padStart(5, "0")}` : "";
  return damage(space() + degrees + minutes + fraction + pick(["", ",", " ", ", "]) + pick(latitude ? ["N", "S", "n"] : ["E", "W", "w"]) + space(), 0.25);
}

/** Points with extra weight on zone, band, pole, equator and cell borders. */
function point() {
  const latitude = pick([
    () => between(-90, 90), () => between(-80, 84), () => 8 * integer(-10, 10) + between(-1e-6, 1e-6),
    () => between(-1e-7, 1e-7), () => between(83.9, 90), () => between(-90, -79.9), () => integer(-90, 90), () => between(55, 85),
  ])();
  const longitude = pick([
    () => between(-180, 180), () => 6 * integer(-30, 30) + between(-1e-6, 1e-6), () => integer(-180, 180), () => between(0, 42),
    () => 180 - between(0, 1e-7), () => -180 + between(0, 1e-7),
  ])();
  return [Math.max(-90, Math.min(90, latitude)), Math.max(-180, Math.min(180, longitude))];
}

function mgrs() {
  const [latitude, longitude] = point();
  let code = core.encodeMgrs(latitude, longitude, integer(0, 5));
  if (chance(0.2)) code = code.toLowerCase();
  if (chance(0.2)) code = code.replace(/^(\d+)(.)(..)/, "$1 $2 $3 ").replace(/ (\d+)$/, (_, digits) => ` ${digits.slice(0, digits.length / 2)} ${digits.slice(digits.length / 2)}`);
  return damage(code, 0.35);
}

/** UTM with a band letter that is usually the right one. */
function band() {
  const [latitude, longitude] = [between(-80, 84), between(-180, 180)];
  const grid = core.utmUpsForward(latitude, longitude);
  const letter = core.encodeMgrs(latitude, longitude, 0).charAt(2);
  return [
    "band", damage(String(grid.zone), 0.05), damage(chance(0.15) ? pick([..."CDEFGHJKLMNPQRSTUVWXst"]) : letter, 0.05),
    decimal(grid.easting), decimal(grid.northing), String(integer(0, 5)),
  ];
}

/** Zone, letter or word, easting and northing in one text. */
function utmText() {
  const [, zone, letter, x, y, precision] = chance(0.5)
    ? band()
    : ["", String(integer(0, 61)), pick(["N", "S", "n", "s", "north", "south", "SOUTH"]), decimal(easting()), decimal(northing()), String(integer(0, 5))];
  const [gap, between1, between2] = [pick(["", "", " "]), pick([" ", "  ", "\t", "\u00a0"]), pick([" ", "  ", "\n"])];
  const [e, n] = pick([["", ""], ["", ""], [" E", " N"], ["E", "N"], ["mE", "mN"], [" me", " mn"], ["", " N"], [" N", " E"]]);
  const head = chance(0.15) ? `${pick(["UPS", "ups", "UPS ", ""])}${gap}${letter}` : `${zone}${gap}${letter}`;
  return ["utm-text", damage(`${head}${between1}${x}${e}${between2}${y}${n}`, 0.15), precision];
}

/** A point in a random supported system, to another one. */
function crs() {
  const latitude = chance(0.2) ? between(-90, 90) : between(-80, 84);
  const longitude = between(-180, 180);
  const own = 32600 + (latitude < 0 ? 100 : 0) + core.utmUpsForward(Math.max(-79, Math.min(83, latitude)), longitude).zone;
  const systems = ["EPSG:4326", "EPSG:3857", `EPSG:${own}`, latitude < 0 ? "EPSG:5042" : "EPSG:5041", String(own), "epsg:4326", " 3857"];
  const from = pick(systems);
  let x = between(-1, 1) * 3e6;
  let y = between(-1, 1) * 3e6;
  try {
    ({ x, y } = core.transformCrs(4326, from, longitude, latitude));
  } catch {
    // Outside that system: keep the random numbers.
  }
  return ["crs", chance(0.05) ? epsg() : from, chance(0.1) ? epsg() : pick(systems), decimal(x), decimal(y)];
}

const epsg = () => damage(pick(["EPSG:4326", "4326", "epsg:3857", "3857", "EPSG:5041", "5042", `EPSG:326${integer(0, 6)}${integer(0, 9)}`, `327${integer(0, 6)}${integer(0, 9)}`, "EPSG:04326", "EPSG:32636"]), 0.08);
const zone = () => damage(String(integer(0, 61)), 0.05);
const northing = () => pick([() => between(0, 1e7), () => integer(0, 10000000), () => 1e7 + between(-5, 5), () => between(1e6, 3.5e6)])();
const easting = () => pick([() => between(1e5, 9e5), () => integer(100000, 900000), () => between(8e5, 3.3e6)])();
const metres = () => pick([() => between(-7e6, 7e6), () => between(-1, 1), () => 0, () => between(-2e7, 2e7), () => 10 ** between(-20, 300)])();

// Cell for a missing crs: undefined in JavaScript, null in Java.
const NOTHING = "<nothing>";
const KINDS = {
  geographic: { codes: ["EPSG:4326", "4326", "epsg:4326"], axes: ["latitude", "longitude"] },
  geographic3D: { codes: ["EPSG:4979", "4979", " EPSG:4979"], axes: ["latitude", "longitude", "height"] },
  geocentric: { codes: ["EPSG:4978", "4978", "epsg:4978 "], axes: ["x", "y", "z"] },
  projected: { codes: ["EPSG:3857", "3857"], axes: ["easting", "northing"] },
};
const kindNames = Object.keys(KINDS);

/** A code of a kind; for a projected one usually the zone of the position. */
function codeOf(kind, latitude, longitude) {
  if (kind !== "projected" || chance(0.25)) return pick(KINDS[kind].codes);
  const { zone: own, north } = core.utmUpsForward(latitude, longitude);
  const near = own === 0 ? 0 : 1 + ((own + pick([0, 0, 0, 0, 1, 59]) + 59) % 60);
  const number = near === 0 || chance(0.05) ? (north ? 5041 : 5042) : (north ? 32600 : 32700) + near;
  return chance(0.5) ? `EPSG:${number}` : String(number);
}

const height = () => pick([() => between(-500, 9000), () => 0, () => between(-3e5, 0), () => between(-1e4, 1e6), () => between(-6.4e6, 4e8)])();

/** Text for both parsers, or the shortest text of a number for both languages. */
const cell = (mode, value, digits) => (mode === "number" ? String(value) : damage(decimal(value, digits), 0.04));

/** One { latitude, longitude[, height] } object to one of the functions that take it. */
function named() {
  const mode = pick(["text", "number"]);
  const name = pick(["mgrs", "gars", "georef", "utm", "ecef", "ecef-with-height"]);
  let position = point();
  if (chance(0.15)) position.reverse(); // swapped: another place, or out of range
  const wrongPrecision = chance(0.04);
  if (wrongPrecision) position = point(); // one fault a call: the order of two is free
  const call = ["named", mode, name, ...position.map((value) => (wrongPrecision ? String(value) : cell(mode, value)))];
  if (name === "mgrs" || name === "georef") call.push(String(wrongPrecision ? pick([-1, 6]) : integer(0, 5)));
  if (name === "ecef-with-height") call.push(cell(mode, height()));
  return call;
}

/**
 * A position with named coordinates, to another CRS: mode, source, target, the
 * names, the values. Now and then the names are those of another kind.
 */
function crsPoint() {
  const mode = pick(["text", "number"]);
  const [latitude, longitude] = chance(0.3) ? point() : [between(-80, 84), between(-180, 180)];
  const kind = pick(kindNames);
  const source = codeOf(kind, latitude, longitude);
  let values = KINDS[kind].axes.map(metres);
  try {
    const result = core.transformPoint({ crs: "EPSG:4979", latitude, longitude, height: height() }, source);
    values = KINDS[kind].axes.map((axis) => result[axis]);
  } catch {
    // Outside that system: keep the random numbers.
  }
  if (chance(0.03)) values.reverse();
  if (mode === "number" && chance(0.03)) values[integer(0, values.length - 1)] = pick([NaN, Infinity, -Infinity, -0]);
  let { axes } = KINDS[kind];
  if (chance(0.05)) {
    ({ axes } = KINDS[pick(kindNames)]);
    values = axes.map((_, index) => values[index] ?? 0);
  }
  const target = codeOf(pick(kindNames), latitude, longitude);
  return [
    "point", mode, chance(0.03) ? pick([NOTHING, crsCode()]) : source, chance(0.03) ? pick([NOTHING, crsCode()]) : target,
    axes.join(","), ...values.map((value) => cell(mode, value, integer(3, 12))),
  ];
}

const crsCode = () => (chance(0.4)
  ? damage(pick(kindNames.flatMap((kind) => KINDS[kind].codes)), 0.2)
  : pick([epsg, () => String(integer(32590, 32770)), () => `EPSG:${integer(4970, 5050)}`])());

/** Convergence and scale in the standard zone, its neighbours, UPS or any other. */
function factors() {
  const mode = pick(["text", "number"]);
  const position = point();
  const own = core.utmUpsForward(...position).zone;
  if (chance(0.05)) position.reverse();
  const zone = pick(["", "", "", own, own, ((own + 58) % 60) + 1, (own % 60) + 1, 0, 0, integer(-2, 63)]);
  return ["factors", mode, ...position.map((value) => cell(mode, value)), String(zone)];
}

const FRAME_INPUT = {
  toEnu: "geodetic", toNed: "geodetic", ecefToEnu: "ecef", ecefToNed: "ecef",
  fromEnu: "local", fromNed: "local", enuToEcef: "local", nedToEcef: "local",
};

/** A local frame somewhere, and a position near it or anywhere. */
function frame() {
  const mode = pick(["text", "number"]);
  const method = pick(Object.keys(FRAME_INPUT));
  const origin = [...point(), height()];
  let position = [...point(), height()];
  if (chance(0.6)) {
    const reach = 10 ** between(-9, 1); // degrees
    position = [origin[0] + between(-reach, reach), origin[1] + between(-reach, reach), origin[2] + between(-1e4, 1e4)];
    position[0] = Math.max(-90, Math.min(90, position[0]));
    position[1] = Math.max(-180, Math.min(180, position[1]));
  }
  if (chance(0.05)) position = [...origin];
  if (FRAME_INPUT[method] === "ecef") {
    const { x, y, z } = core.geodeticToEcef(...position);
    position = chance(0.05) ? [metres(), metres(), metres()] : [x, y, z];
  } else if (FRAME_INPUT[method] === "local") {
    const reach = 10 ** between(-3, 6.5);
    position = chance(0.05) ? [metres(), metres(), metres()] : [between(-reach, reach), between(-reach, reach), between(-1e4, 1e4)];
    if (chance(0.1)) position[integer(0, 2)] = 0;
  }
  // Java refuses a latitude of NaN as out of range, in the record it is part of.
  if (mode === "number" && chance(0.03)) position[FRAME_INPUT[method] === "geodetic" ? 2 : integer(0, 2)] = pick([NaN, Infinity, -Infinity, -0]);
  return ["frame", mode, method, ...[...origin, ...position].map((value) => cell(mode, value))];
}

const TURKIYE = turkiye.TURKIYE_CRS_CODES.map((code) => turkiye.getTurkiyeCrs(code));
const AREA = turkiye.getTurkiyeCrs("EPSG:5252").areaOfUse;
/** ED50 stands alone; TUREF and WGS 84 are taken as equal. */
const isEd50 = (crs) => crs.datum.includes("1950");
const isFlat = (crs) => crs.kind === "geographic" || crs.kind === "projected";

/** The numbers of a position in a system of the Türkiye module, in axis order. */
function turkiyeValues(crs, latitude, longitude, height) {
  const start = isEd50(crs)
    ? { crs: "EPSG:4230", latitude, longitude }
    : { crs: "EPSG:5251", latitude, longitude, height };
  const result = turkiye.transformTurkiyePoint(start, crs.code);
  return crs.axes.map((axis) => result[axis]);
}

/** The same outside Türkiye, for which the module itself gives no numbers. */
function outsideValues(crs) {
  const [dLatitude, dLongitude] = pick([[between(10, 40), 0], [-between(10, 40), 0], [0, between(30, 90)], [0, -between(30, 90)]]);
  const [latitude, longitude] = [between(AREA.south, AREA.north), between(AREA.west, AREA.east)];
  if (crs.kind === "projected") {
    const [northing, easting] = [between(3.8e6, 4.8e6), between(2e5, 8e5) + prefix(crs) * 1e6];
    const values = { northing: northing + dLatitude * 111000, easting: easting + dLongitude * 85000 };
    return crs.axes.map((axis) => values[axis]);
  }
  const place = { latitude: latitude + dLatitude, longitude: longitude + dLongitude, height: height() };
  if (crs.kind === "geocentric") Object.assign(place, core.geodeticToEcef(place));
  return crs.axes.map((axis) => place[axis]);
}
/** The number of the zone in front of the easting, or 0. */
const prefix = (crs) => Number(/Gauss-Kruger zone (\d+)$/.exec(crs.name)?.[1] ?? 0);
/** Degrees from the central meridian of a system with a zone number, or 0. */
const fromMeridian = (crs, longitude) => (prefix(crs) === 0 ? 0 : Math.abs(longitude - 3 * prefix(crs)));
/**
 * A longitude of the area which the system can hold: with a zone number, 500 km
 * from the central meridian, which is 5.4 to 6.2 degrees in Türkiye.
 */
const longitudeIn = (crs) => (prefix(crs) === 0
  ? between(AREA.west, AREA.east)
  : between(Math.max(AREA.west, 3 * prefix(crs) - 5.4), Math.min(AREA.east, 3 * prefix(crs) + 5.4)));

function turkiyeCode(crs) {
  const digits = crs.code.slice(5);
  return damage(pick([crs.code, crs.code, digits, `epsg:${digits}`, ` ${digits}`]), 0.02);
}

/** As crsPoint, between the systems of the Türkiye module. */
function turkiyePoint() {
  const mode = pick(["text", "number"]);
  const source = pick(TURKIYE);
  const related = TURKIYE.filter((crs) => isEd50(crs) === isEd50(source) && (!isFlat(source) || isFlat(crs)));
  const target = pick(chance(0.85) ? related : TURKIYE);
  let latitude = between(AREA.south, AREA.north);
  let longitude = chance(0.9) ? longitudeIn(source) : between(AREA.west, AREA.east);
  if (chance(0.15)) {
    // On the limit, or up to 1e-6 degrees off it.
    const off = pick([0, 0, 1e-9, 1e-7, 1e-6]) * pick([-1, 1]);
    if (chance(0.5)) latitude = pick([AREA.south, AREA.north]) + off;
    else longitude = pick([AREA.west, AREA.east]) + off;
  }
  let values;
  try {
    values = chance(0.1) ? outsideValues(source) : turkiyeValues(source, latitude, longitude, height());
  } catch {
    values = outsideValues(source); // just outside, or too far for this system
  }
  // The easting of a neighbouring zone.
  if (prefix(source) > 0 && chance(0.1)) values[source.axes.indexOf("easting")] += pick([-1e6, 1e6]);
  if (chance(0.05)) values.reverse();
  if (chance(0.03)) values = values.map(metres);
  if (mode === "number" && chance(0.03)) values[integer(0, values.length - 1)] = pick([NaN, Infinity, -Infinity, -0]);
  let axes = source.kind === "projected" ? ["easting", "northing"] : source.axes;
  if (source.axes[0] === "northing") values.reverse();
  const from = chance(0.03) ? pick([NOTHING, crsCode()]) : turkiyeCode(source);
  const foreign = core.isSupportedCrs(from) && !["EPSG:4326", "EPSG:4978", "EPSG:4979"].includes(core.getCrs(from).code);
  if (foreign || chance(0.03)) {
    // One fault a call: a system that is not in the module gets its own
    // names and sound numbers.
    ({ axes } = KINDS[foreign ? core.getCrs(from).kind : pick(kindNames)]);
    values = axes.map((_, index) => values[index] ?? 0);
  }
  return [
    "turkiye", mode, from, chance(0.03) ? pick([NOTHING, crsCode()]) : turkiyeCode(target),
    axes.join(","), ...values.map((value) => (foreign ? (Number.isFinite(value) ? value : 0).toFixed(6) : cell(mode, value, integer(3, 12)))),
  ];
}

const unit = Object.values(core.UNIT_CATEGORIES).map((category) => [category.id, category.units.map(({ id }) => id)]);

const GENERATORS = [
  [8, () => ["dms", angle(true), angle(false)]],
  [2, () => ["nmea", nmea(true), nmea(false)]],
  [4, () => ["dd", ...point().map((value) => decimal(value, integer(0, 15))), String(integer(0, 5))]],
  [3, () => ["utm", zone(), damage(pick(["N", "S", "S", "n", " s ", "north", "south", " South"]), 0.05), decimal(easting()), decimal(northing()), String(integer(0, 5))]],
  [3, band],
  [4, utmText],
  [4, () => ["mgrs", mgrs(), String(integer(0, 5))]],
  [1, () => ["gars", damage(core.encodeGars(...point().reverse()), 0.4)]],
  [1, () => ["georef", damage(core.encodeGeoref(...point().reverse(), integer(0, 5)), 0.4)]],
  [2, () => ["encode", ...point().map(String), String(integer(0, 5))]],
  [2, () => ["format", String(pick([() => between(-180, 180), () => integer(-648000, 648000) / 3600, () => integer(-20000, 20000) / 1024 ])()), String(integer(0, 9))]],
  [4, crs],
  [2, () => ["ecef", ...point().map((value) => decimal(value)), decimal(metres())]],
  [2, () => ["geodetic", decimal(metres()), decimal(metres()), decimal(metres())]],
  [3, () => {
    const [category, units] = pick(unit);
    return ["units", decimal(metres()), damage(category, 0.02), damage(pick(units), 0.02), pick(pick([units, units, units, pick(unit)[1]])), String(chance(0.02) ? pick([-1, 101]) : integer(0, 60))];
  }],
  [1, () => ["inverse", ...point().map(String), ...point().map(String)]],
  [1, () => ["direct", ...point().map(String), String(between(-180, 180)), String(between(0, 2e7))]],
  [6, named],
  [9, crsPoint],
  [1, () => ["describe", chance(0.02) ? NOTHING : crsCode()]],
  [1, () => ["supported", chance(0.02) ? NOTHING : crsCode()]],
  [4, factors],
  [6, frame],
  [8, turkiyePoint],
  [1, () => ["turkiye-describe", chance(0.02) ? NOTHING : pick([crsCode, () => turkiyeCode(pick(TURKIYE)), () => String(integer(2200, 2330)), () => `EPSG:${integer(5245, 5280)}`])()]],
];
const TICKETS = GENERATORS.flatMap(([weight, make]) => Array(weight).fill(make));

// ----------------------------------------------------------------- JavaScript

const number = (value) => (Object.is(value, -0) ? "=-0" : `=${value}`);
function source(value, precision) {
  const r = core.coordinateResults(value, precision);
  return [number(value.latitude), number(value.longitude), r.dd, r.dms, r.ddm, r.mgrs, r.utmUps, r.gars, r.georef, String(r.mgrsFinerThanSource), core.encodeMgrs(value, precision)];
}
const definition = (r) => {
  const { west, south, east, north } = r.areaOfUse;
  return [r.code, r.name, r.kind, r.axes.join(","), r.unit, r.datum, ...[west, south, east, north].map(number)];
};
/** Java names the easting first whatever the order of EPSG is. */
const AXES = ["latitude", "longitude", "height", "x", "y", "z", "easting", "northing"];
function positionCells(result) {
  const axes = AXES.filter((axis) => axis in result);
  return [result.crs, axes.join(","), ...axes.map((axis) => number(result[axis]))];
}
function namedPosition(mode, from, axes, values) {
  const point = { crs: crsArgument(from) };
  axes.split(",").forEach((axis, index) => {
    point[axis] = read(mode, values[index]);
  });
  return point;
}
const fraction = (value) => (value === null ? "null" : `${value.numerator}/${value.denominator}`);
const LISTS = {
  "crs codes": () => core.SUPPORTED_CRS_CODES,
  "turkiye codes": () => turkiye.TURKIYE_CRS_CODES,
  "categories": () => core.UNIT_CATEGORIES.map(({ id }) => id),
  ...Object.fromEntries(unit.map(([id, units]) => [`units of ${id}`, () => units])),
};
const read = (mode, value) => (mode === "number" ? Number(value) : value);
const crsArgument = (value) => (value === NOTHING ? undefined : value);
const NAMED = {
  mgrs: (point, precision) => [core.encodeMgrs(point, Number(precision))],
  gars: (point) => [core.encodeGars(point)],
  georef: (point, precision) => [core.encodeGeoref(point, Number(precision))],
  utm: (point) => {
    const r = core.utmUpsForward(point);
    return [String(r.zone), String(r.north), number(r.easting), number(r.northing)];
  },
  ecef: (point) => {
    const r = core.geodeticToEcef(point);
    return [r.x, r.y, r.z].map(number);
  },
  "ecef-with-height": (point, height, mode) => NAMED.ecef({ ...point, height: read(mode, height) }),
};
const geoPoint = (latitude, longitude) => ({ latitude: Number(latitude), longitude: Number(longitude) });
const OPERATIONS = {
  dms: (a, b) => source(core.fromDms(a, b), 5),
  nmea: (a, b) => source(core.fromNmea(a, b), 5),
  dd: (a, b, p) => source(core.fromDecimalDegrees(a, b), Number(p)),
  utm: (z, h, x, y, p) => source(core.fromUtmUps(z, h, x, y), Number(p)),
  "utm-text": (text, p) => source(core.fromUtmText(text), Number(p)),
  band: (z, h, x, y, p) => source(core.fromUtmBand(z, h, x, y), Number(p)),
  mgrs: (a, p) => source(core.fromMgrs(a), Number(p)),
  gars: (a) => source(core.fromGars(a), 2),
  georef: (a) => source(core.fromGeoref(a), 2),
  encode: (a, b, p) => [core.encodeMgrs(Number(a), Number(b), Number(p))],
  format: (a, d) => [core.formatDms, core.formatDdm, core.formatNmea].map((format) => format(Number(a), "longitude", Number(d))),
  crs: (a, b, x, y) => {
    const r = core.transformCrs(a, b, x, y);
    return [number(r.x), number(r.y), r.source, r.target, `~${r.formattedX}`, `~${r.formattedY}`];
  },
  ecef: (a, b, h) => {
    const r = core.geodeticToEcef(a, b, h);
    return [r.x, r.y, r.z].map(number);
  },
  geodetic: (x, y, z) => {
    const r = core.ecefToGeodetic(x, y, z);
    return [r.latitude, r.longitude, r.height].map(number);
  },
  units: (value, category, from, to, precision) => {
    const r = core.convertUnits(value, category, from, to, Number(precision));
    return [r.value, String(r.exactDecimal), String(r.rounded), fraction(r.exactValue), fraction(r.exactMetres), fraction(r.exactFactor), r.factor, r.from.symbol, r.to.symbol];
  },
  inverse: (a, b, c, d) => [number(core.inverseGeodesic(geoPoint(a, b), geoPoint(c, d)).distanceMetres)],
  direct: (a, b, bearing, distance) => {
    const r = core.directGeodesic(geoPoint(a, b), Number(bearing), Number(distance));
    return [number(r.latitude), number(r.longitude)];
  },
  named: (mode, name, latitude, longitude, third) =>
    NAMED[name]({ latitude: read(mode, latitude), longitude: read(mode, longitude) }, third, mode),
  point: (mode, from, to, axes, ...values) => {
    const { crs: code, ...coordinates } = core.transformPoint(namedPosition(mode, from, axes, values), crsArgument(to));
    return [code, Object.keys(coordinates).join(","), ...Object.values(coordinates).map(number)];
  },
  describe: (value) => definition(core.getCrs(crsArgument(value))),
  supported: (value) => [String(core.isSupportedCrs(crsArgument(value)))],
  factors: (mode, latitude, longitude, zone) => {
    const point = { latitude: read(mode, latitude), longitude: read(mode, longitude) };
    const r = zone === "" ? core.gridFactors(point) : core.gridFactors(point, { zone: Number(zone) });
    return [String(r.zone), String(r.north), number(r.convergenceDegrees), number(r.scale)];
  },
  frame: (mode, method, ...values) => {
    const [latitude, longitude, height, a, b, c] = values.map((value) => read(mode, value));
    const local = core.createLocalFrame({ latitude, longitude, height });
    const axes = {
      geodetic: ["latitude", "longitude", "height"],
      ecef: ["x", "y", "z"],
      local: method.toLowerCase().includes("enu") ? ["east", "north", "up"] : ["north", "east", "down"],
    }[FRAME_INPUT[method]];
    return Object.values(local[method]({ [axes[0]]: a, [axes[1]]: b, [axes[2]]: c })).map(number);
  },
  turkiye: (mode, from, to, axes, ...values) => {
    const r = turkiye.transformTurkiyePoint(namedPosition(mode, from, axes, values), crsArgument(to));
    return [...positionCells(r), String(r.operation), number(r.accuracyMetres)];
  },
  "turkiye-describe": (value) => definition(turkiye.getTurkiyeCrs(crsArgument(value))),
  list: (name) => [...LISTS[name]()],
};

function runJavaScript([operation, ...values]) {
  try {
    return OPERATIONS[operation](...values);
  } catch (error) {
    return [error instanceof core.ConvertToolsError ? `!${error.code}` : `!!${error.name}: ${error.message}`];
  }
}

// ----------------------------------------------------------------------- Java

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

function run(command, args, input, statuses = [0]) {
  const result = spawnSync(command, args, { input, encoding: "utf8", maxBuffer: 2 ** 30 });
  if (result.error) throw result.error;
  if (!statuses.includes(result.status)) throw new Error(`${command} failed (${result.status}): ${result.stderr.slice(0, 2000)}`);
  return result.stdout;
}

function javaFiles(directory) {
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".java"))
    .map((name) => join(directory, name));
}

/** Every character outside printable ASCII, and the backslash, as \uXXXX. */
const escape = (text) => text.replace(/[^ -[\]-~]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

function runJava(calls) {
  const classes = mkdtempSync(join(tmpdir(), "convert-tools-parity-"));
  try {
    return compileAndRun(classes, calls);
  } finally {
    rmSync(classes, { recursive: true, force: true });
  }
}

function compileAndRun(classes, calls) {
  run("javac", [
    "--release", "17", "-encoding", "UTF-8", "-d", classes,
    ...javaFiles(join(ROOT, "packages/core-java/src/main/java")),
    ...["ParityRunner", "ErrorContractTest"].map((name) => join(ROOT, `packages/core-java/src/test/java/io/github/omcoskun/converttools/${name}.java`)),
  ]);
  const input = calls.map((call) => call.map(escape).join("\t")).join("\n") + "\n";
  const lines = run("java", ["-cp", classes, "io.github.omcoskun.converttools.ParityRunner"], input).split("\n");
  lines.pop();
  if (lines.length !== calls.length) throw new Error(`Java answered ${lines.length} of ${calls.length} calls`);
  return lines.map((line) => line.split("\t"));
}

// ----------------------------------------------------------------- comparison

// The two languages may use different sin, cos and atan2, which differ in the
// last bit: allow 5 nm (or 1e-13 degrees, 11 nm) and, for very large numbers,
// a few units in the last place. A value on a rounding border may then be
// written with another last digit; those are counted. MGRS, GARS and GEOREF
// codes must be equal.
const SOURCES = new Set(["dms", "nmea", "dd", "utm", "utm-text", "band", "mgrs", "gars", "georef"]);
const ROUNDED_COLUMNS = new Set([2, 3, 4, 6]); // dd, dms, ddm, utmUps
let lastDigits = 0;
let formattedDigits = 0;

/** Columns of latitude and longitude, or none. */
function degreeColumns([operation, , method], row) {
  if (SOURCES.has(operation) || operation === "direct" || operation === "geodetic") return [0, 1];
  if (operation === "crs" && row[3] === "EPSG:4326") return [1, 0];
  if ((operation === "point" || operation === "turkiye") && row[1].startsWith("latitude,longitude")) return [2, 3];
  if (operation === "frame" && method.startsWith("from")) return [0, 1];
  return [];
}

function sameNumber(call, column, first, second, row, exact) {
  const [operation] = call;
  const a = Number(first.slice(1));
  const b = Number(second.slice(1));
  let tolerance = 5e-9;
  // Positions computed by direct() add up more operations: twice the slack.
  const [latitudeColumn, longitudeColumn] = degreeColumns(call, row);
  if (operation === "factors") tolerance = column === 2 ? 2e-13 : 1e-14;
  // The difference of two places as far away as the Moon keeps their rounding.
  else if (operation === "frame") tolerance = Math.max(tolerance, 5e-16 * Math.max(...call.slice(3).map((text) => Math.abs(parseFloat(text)) || 0)));
  if (column === latitudeColumn || column === longitudeColumn) {
    // A degree of longitude shrinks towards the poles.
    const latitude = Number(row[latitudeColumn].slice(1));
    tolerance = operation === "direct" ? 2e-13 : 1e-13;
    if (column === longitudeColumn) tolerance /= Math.max(Math.cos((latitude * Math.PI) / 180), 1e-9);
  }
  tolerance = Math.max(tolerance, Math.abs(a) * 2e-15);
  if (exact) tolerance = 0;
  return Math.abs(a - b) <= tolerance && (a !== 0 || b !== 0 || Object.is(a, b));
}

/** Same text except for one unit in the last digit of some numbers. */
function sameButLastDigit(first, second) {
  const numbers = /\d+(?:\.\d+)?/g;
  if (first.replace(numbers, "#") !== second.replace(numbers, "#")) return false;
  const digits = (text) => text.match(numbers).map((part) => [part.length, BigInt(part.replace(".", ""))]);
  const other = digits(second);
  return digits(first).every(([length, value], index) => {
    const difference = value - other[index][1];
    return length === other[index][0] && difference >= -1n && difference <= 1n;
  });
}

/** The text of a coordinate must be its own value rounded to 8 decimals. */
function isRounded(text, value) {
  const exact = Number(value.slice(1));
  return Math.abs(Number(text.slice(1)) - exact) <= 5.001e-9 + Math.abs(exact) * 2.3e-16;
}

function sameCell(call, column, first, second, row, other, exact) {
  const [operation] = call;
  if (first === second) return true;
  if (second === undefined) return false;
  if (first.startsWith("~") && second.startsWith("~")) {
    // formattedX/Y; the values themselves, x and y, are compared above.
    formattedDigits += 1;
    return isRounded(first, row[column - 4]) && isRounded(second, other[column - 4]);
  }
  if (first.startsWith("=") && second.startsWith("=")) return sameNumber(call, column, first, second, row, exact);
  if (SOURCES.has(operation) && ROUNDED_COLUMNS.has(column) && sameButLastDigit(first, second)) {
    lastDigits += 1;
    return true;
  }
  return false;
}

const calls = Array.from({ length: COUNT }, () => pick(TICKETS)());
// The catalogues are short enough to compare whole.
calls.push(...core.SUPPORTED_CRS_CODES.map((code) => ["describe", code]));
calls.push(...turkiye.TURKIYE_CRS_CODES.map((code) => ["turkiye-describe", code]));
calls.push(...Object.keys(LISTS).map((name) => ["list", name]));
// Every pair of units, also of two categories.
const everyUnit = unit.flatMap(([category, units]) => units.map((id) => [category, id]));
for (const [category, from] of everyUnit) {
  for (const [, to] of everyUnit) {
    calls.push(["units", String(integer(-1000, 1000)), category, from, to, "24"], ["units", metres().toFixed(9), category, from, to, String(integer(0, 60))]);
  }
}
// Every pair of the Türkiye module, inside and outside its area.
const everyPair = [];
for (const from of TURKIYE) {
  for (const to of TURKIYE) {
    let longitude;
    do longitude = longitudeIn(from); while (fromMeridian(to, longitude) > 5.4 && fromMeridian(to, longitude) < 6.2);
    const inside = turkiyeValues(from, between(AREA.south, AREA.north), longitude, between(-100, 5000));
    for (const [values, place] of [[inside, "inside"], [outsideValues(from), "outside"]]) {
      let expected = place === "inside" && fromMeridian(to, longitude) < 6 ? null : "!OUTSIDE_CRS_DOMAIN";
      if (isFlat(from) && !isFlat(to)) expected = "!INVALID_ARGUMENT";
      if (isEd50(from) !== isEd50(to)) expected = "!UNSUPPORTED_CRS";
      const order = from.axes[0] === "northing" ? [1, 0] : values.map((_, index) => index);
      everyPair.push({ index: calls.length, expected, operation: from.datum === to.datum ? "null" : "EPSG:5261" });
      calls.push(["turkiye", "number", from.code, to.code, order.map((at) => from.axes[at]).join(","), ...order.map((at) => String(values[at]))]);
    }
  }
}
const javaScript = calls.map(runJavaScript);
const java = runJava(calls);

const accepted = {};
const refused = {};
const failures = [];
calls.forEach((call, index) => {
  const [operation] = call;
  const js = javaScript[index];
  const jv = java[index];
  const counts = js[0].startsWith("!") ? refused : accepted;
  counts[operation] = (counts[operation] ?? 0) + 1;
  const crashed = js[0].startsWith("!!") || jv[0].startsWith("!!");
  // To its own CRS a position keeps the numbers it was given.
  const exact = js.length > 1 && (
    (operation === "point" && core.getCrs(call[2]).code === js[0])
    || (operation === "turkiye" && (turkiye.getTurkiyeCrs(call[2]).code === js[0] || (call[4] === "x,y,z" && js[1] === "x,y,z"))));
  if (crashed || js.length !== jv.length || !js.every((cell, column) => sameCell(call, column, cell, jv[column], js, jv, exact))) {
    failures.push(`${call.map(escape).join(" | ")}\n    js   ${js.join(" | ")}\n    java ${jv.join(" | ")}`);
  }
  if (SOURCES.has(operation) && js.length > 1 && js[10] !== js[5].replaceAll(" ", "")) {
    failures.push(`${call.map(escape).join(" | ")}\n    encodeMgrs(source) ${js[10]}\n    coordinateResults  ${js[5]}`);
  }
});

// Every pair of kinds must give positions, except from two to three
// coordinates, which must always be refused.
const pairs = new Map(kindNames.flatMap((from) => kindNames.map((to) => [`${from} to ${to}`, 0])));
calls.forEach(([operation, , from, to], index) => {
  if (operation !== "point" || javaScript[index].length === 1) return;
  const pair = `${core.getCrs(from).kind} to ${core.getCrs(to).kind}`;
  pairs.set(pair, pairs.get(pair) + 1);
});
for (const [pair, count] of pairs) {
  const possible = !/^(geographic|projected) to (geographic3D|geocentric)$/.test(pair);
  if (possible ? COUNT >= 10000 && count === 0 : count > 0) failures.push(`${pair}: ${count} calls gave a position`);
}

// The pairs of the Türkiye module, against the rules instead of each other.
for (const { index, expected, operation } of everyPair) {
  const [first] = javaScript[index];
  const right = expected === null
    ? first === calls[index][3] && javaScript[index].slice(-2).join() === `${operation},=${operation === "null" ? 0 : 1}`
    : first === expected;
  if (!right) failures.push(`${calls[index].join(" | ")}\n    ${javaScript[index].join(" | ")}, not ${expected ?? operation}`);
}

// ----------------------------------------------- shapes only JavaScript knows

const TAKES_POINT = [
  ["encodeMgrs", 2], ["encodeGars", 1], ["encodeGeoref", 2], ["utmUpsForward", 1], ["geodeticToEcef", 1],
];
const NOT_A_NUMBER = [null, true, false, {}, [], [39], "", " ", "abc", "39 N", 39n, Symbol("39"), new Date(0), () => 39];

const LOCAL = core.createLocalFrame({ latitude: 39, longitude: 35, height: 1000 });
const PLACE = { latitude: 39.1, longitude: 35.1, height: 900 };
const FRAME_EXAMPLES = {
  toEnu: PLACE, toNed: PLACE, ecefToEnu: core.geodeticToEcef(PLACE), ecefToNed: core.geodeticToEcef(PLACE),
  fromEnu: LOCAL.toEnu(PLACE), fromNed: LOCAL.toNed(PLACE), enuToEcef: LOCAL.toEnu(PLACE), nedToEcef: LOCAL.toNed(PLACE),
};
const NOT_A_POINT = [undefined, null, 39, "39", [39, 35], () => 39, true];

/** Wrong shapes for the grid factors, the local frame and the Türkiye module. */
function newerShape() {
  const good = { latitude: between(35, 43), longitude: between(26, 44) };
  const field = pick(["latitude", "longitude"]);
  const bad = pick(NOT_A_NUMBER);
  const method = pick(Object.keys(FRAME_EXAMPLES));
  const input = FRAME_EXAMPLES[method];
  const axis = pick(Object.keys(input));
  const opposite = FRAME_INPUT[method] === "local" && ("up" in input ? "down" : "up");
  const crs = pick(TURKIYE);
  const values = turkiyeValues(crs, good.latitude, longitudeIn(crs), 100);
  const position = { crs: crs.code, ...Object.fromEntries(crs.axes.map((name, index) => [name, values[index]])) };
  const crsAxis = pick(crs.axes);
  const foreign = pick(AXES.filter((name) => !crs.axes.includes(name)));
  const range = ["INVALID_NUMBER", "LATITUDE_OUT_OF_RANGE", "LONGITUDE_OUT_OF_RANGE"];
  return pick([
    [`gridFactors without ${field}`, () => core.gridFactors({ ...good, [field]: undefined }), ["INVALID_ARGUMENT"]],
    [`gridFactors, ${field} ${typeof bad}`, () => core.gridFactors({ ...good, [field]: bad }), range],
    ["gridFactors of no point", () => core.gridFactors(pick(NOT_A_POINT)), ["INVALID_ARGUMENT"]],
    ["gridFactors, zone of a wrong type", () => core.gridFactors(good, { zone: pick(["36", "", null, 36.5, NaN, Infinity, true, 36n, {}, [36]]) }), ["INVALID_ZONE"]],
    ["gridFactors, wrong options", () => core.gridFactors(good, pick([36, "36", null, [], { Zone: 36 }, { zones: 1 }])), ["INVALID_ARGUMENT"]],
    ["points.map(gridFactors)", () => [good].map(core.gridFactors), ["INVALID_ARGUMENT"]],
    ["createLocalFrame without height", () => core.createLocalFrame(good), ["INVALID_ARGUMENT"]],
    ["a frame at a point in another CRS", () => core.createLocalFrame({ ...good, height: 0, crs: pick(["EPSG:4230", 5252, "ED50", null]) }), ["UNSUPPORTED_CRS"]],
    [`createLocalFrame without ${field}`, () => core.createLocalFrame({ ...good, height: 0, [field]: undefined }), ["INVALID_ARGUMENT"]],
    [`createLocalFrame, ${field} ${typeof bad}`, () => core.createLocalFrame({ ...good, height: 0, [field]: bad }), range],
    [`createLocalFrame, height ${typeof bad}`, () => core.createLocalFrame({ ...good, height: bad }), ["INVALID_NUMBER"]],
    ["createLocalFrame of no point", () => core.createLocalFrame(pick(NOT_A_POINT)), ["INVALID_ARGUMENT"]],
    ["createLocalFrame with a surplus value", () => core.createLocalFrame(good, pick([900, null, {}])), ["INVALID_ARGUMENT"]],
    [`${method}, ${axis} ${typeof bad}`, () => LOCAL[method]({ ...input, [axis]: bad }), range],
    [`${method} of no point`, () => LOCAL[method](pick(NOT_A_POINT)), ["INVALID_ARGUMENT"]],
    [`${method} without ${axis}`, () => LOCAL[method]({ ...input, [axis]: undefined }), ["INVALID_ARGUMENT"]],
    ...(opposite ? [[`${method} with ${opposite}`, () => LOCAL[method]({ ...input, [opposite]: 1 }), ["INVALID_ARGUMENT"]]] : []),
    [`Türkiye, ${crs.code} without ${crsAxis}`, () => turkiye.transformTurkiyePoint({ ...position, [crsAxis]: undefined }, crs.code), ["INVALID_ARGUMENT"]],
    [`Türkiye, ${crs.code} with ${foreign}`, () => turkiye.transformTurkiyePoint({ ...position, [foreign]: pick([0, "", null]) }, crs.code), ["INVALID_ARGUMENT"]],
    [`Türkiye, ${crs.code}, ${crsAxis} ${typeof bad}`, () => turkiye.transformTurkiyePoint({ ...position, [crsAxis]: bad }, crs.code), ["INVALID_NUMBER"]],
    ["Türkiye, no point", () => turkiye.transformTurkiyePoint(pick(NOT_A_POINT), crs.code), ["INVALID_ARGUMENT"]],
    ["Türkiye, a target that is no code", () => turkiye.transformTurkiyePoint(position, pick(NOT_A_NUMBER)), ["UNSUPPORTED_CRS"]],
    ["getTurkiyeCrs of no code", () => turkiye.getTurkiyeCrs(pick(NOT_A_NUMBER)), ["UNSUPPORTED_CRS"]],
    ["angle, a value that is no number", () => core.convertUnits(pick(NOT_A_NUMBER.filter((value) => value !== 39n)), "angle", "degree", "nato-mil"), ["INVALID_NUMBER"]],
    ["angle, a length unit", () => core.convertUnits("1", "angle", "degree", pick(core.getCategory("length").units).id), ["UNKNOWN_UNIT"]],
  ]);
}

/** [what was done, the call, the codes it may give] */
function shape() {
  if (chance(0.5)) return newerShape();
  const [latitude, longitude] = [between(-80, 84), between(-180, 180)];
  if (chance(0.5)) {
    const [name, used] = pick(TAKES_POINT);
    const good = { latitude, longitude };
    const field = pick(["latitude", "longitude"]);
    const bad = pick(NOT_A_NUMBER);
    const surplus = pick([longitude, 0, null, "", {}, false]);
    return pick([
      [`${name}, a point in another CRS`, () => core[name]({ ...good, crs: pick(["EPSG:4230", 5252, "ED50", null]) }), ["UNSUPPORTED_CRS"]],
      [`${name} without ${field}`, () => core[name]({ ...good, [field]: undefined }), ["INVALID_ARGUMENT"]],
      [`${name} with a surplus value`, () => core[name](good, ...Array(used - 1).fill(undefined), surplus), ["INVALID_ARGUMENT"]],
      [`points.map(${name})`, () => [good].map(core[name]), ["INVALID_ARGUMENT"]],
      [`${name}, ${field} ${typeof bad}`, () => core[name]({ ...good, [field]: bad }), ["INVALID_NUMBER", "LATITUDE_OUT_OF_RANGE", "LONGITUDE_OUT_OF_RANGE"]],
    ]);
  }
  const source = pick(["EPSG:4326", "EPSG:4979", "EPSG:4978", "EPSG:3857"]);
  const { axes } = core.getCrs(source);
  const good = core.transformPoint({ crs: "EPSG:4979", latitude, longitude, height: 100 }, source);
  const target = source === "EPSG:4326" ? "EPSG:3857" : pick(["EPSG:4326", "EPSG:3857", source]);
  const field = pick(axes);
  const foreign = pick(Object.values(KINDS).flatMap((kind) => kind.axes).filter((axis) => !axes.includes(axis)));
  const bad = pick(NOT_A_NUMBER);
  return pick([
    [`${source} without ${field}`, () => core.transformPoint({ ...good, [field]: undefined }, target), ["INVALID_ARGUMENT"]],
    [`${source} with ${foreign}`, () => core.transformPoint({ ...good, [foreign]: pick([0, "", null]) }, target), ["INVALID_ARGUMENT"]],
    [`${source}, ${field} ${typeof bad}`, () => core.transformPoint({ ...good, [field]: bad }, target), ["INVALID_NUMBER"]],
    ["no point", () => core.transformPoint(pick([undefined, null, 39, "39", [latitude, longitude], () => good]), target), ["INVALID_ARGUMENT"]],
    [`${source} to a value that is no code`, () => core.transformPoint(good, pick(NOT_A_NUMBER)), ["UNSUPPORTED_CRS"]],
  ]);
}

const SHAPES = Math.ceil(COUNT / 10);
for (let n = 0; n < SHAPES; n += 1) {
  const [name, call, codes] = shape();
  let result;
  try {
    result = `gave ${JSON.stringify(call())}`;
  } catch (error) {
    result = error instanceof core.ConvertToolsError ? error.code : `${error.name}: ${error.message}`;
  }
  if (!codes.includes(result)) failures.push(`${name}\n    ${result}, not ${codes.join(" or ")}`);
}
for (const value of [undefined, ...NOT_A_NUMBER]) {
  if (core.isSupportedCrs(value) !== false) failures.push(`isSupportedCrs is true for a ${typeof value}`);
}

// Every method of the local frame must have given a position.
for (const method of Object.keys(FRAME_INPUT)) {
  if (COUNT >= 10000 && !calls.some((call, index) => call[2] === method && javaScript[index].length > 1)) failures.push(`${method}: no call was accepted`);
}

console.log(`seed ${SEED}, ${COUNT} random calls and ${calls.length - COUNT} fixed ones`);
for (const [operation] of Object.entries(OPERATIONS)) {
  console.log(`  ${operation.padEnd(16)} accepted ${String(accepted[operation] ?? 0).padStart(6)}  refused ${String(refused[operation] ?? 0).padStart(6)}`);
}

console.log(`  ${SHAPES} malformed objects, JavaScript only`);
console.log(`  ${lastDigits} texts differ by one in the last digit, ${formattedDigits} formattedX/Y in their last digits`);
if (lastDigits > Math.max(2, COUNT / 10000)) failures.push(`${lastDigits} texts differ in the last digit`);

// A generator that only makes refused input would compare nothing.
for (const operation of Object.keys(OPERATIONS)) {
  if (COUNT >= 10000 && !accepted[operation]) failures.push(`${operation}: no call was accepted`);
}

if (options.geoconvert) {
  printToolVersions(["GeoConvert"]);
  // One angle a line, without what GeoConvert cannot take: white space, the
  // decimal comma and the letter m.
  const angles = [];
  while (angles.length < COUNT) {
    const latitude = angles.length % 2 === 0;
    const text = angle(latitude).trim();
    if (text !== "" && /^[ -~°º′″’”“˚´−–]+$/.test(text) && !/[\s,mM]/.test(text)) angles.push({ text, latitude });
  }
  const lines = run(
    "GeoConvert", ["-g", "-p", "9"],
    `${angles.map(({ text, latitude }) => (latitude ? `${text} 0E` : `0N ${text}`)).join("\n")}\n`,
    [0, 1], // 1: it refused a line
  ).split("\n");
  const counts = { "same value": 0, "both refuse": 0, "we refuse: out of range": 0, "we refuse: sign and letter": 0, "we refuse: sum": 0, "we refuse: 39°.5": 0 };
  angles.forEach(({ text, latitude }, index) => {
    let value;
    let code;
    try {
      const point = latitude ? core.fromDms(text, "0") : core.fromDms("0", text);
      value = latitude ? point.latitude : point.longitude;
    } catch (error) {
      code = error.code;
    }
    const reference = lines[index].startsWith("ERROR") ? undefined : Number(lines[index].split(" ")[latitude ? 0 : 1]);
    let result;
    if (value !== undefined && Math.abs(value - reference) <= 1e-12) result = "same value";
    else if (value === undefined && reference === undefined) result = "both refuse";
    else if (/_OUT_OF_RANGE$/.test(code)) result = "we refuse: out of range";
    else if (code && /[NSEW]/i.test(text) && /[+−–-]/.test(text)) result = "we refuse: sign and letter";
    else if (code && /.[+−–-]/.test(text)) result = "we refuse: sum";
    else if (code && /[^\d:]\.\d+[NSEW]?$/i.test(text)) result = "we refuse: 39°.5";
    else {
      failures.push(`${escape(text)}\n    js         ${value ?? code}\n    GeoConvert ${lines[index]}`);
      return;
    }
    counts[result] += 1;
  });
  console.log(`GeoConvert on ${COUNT} angles`);
  for (const [name, count] of Object.entries(counts)) console.log(`  ${name.padEnd(26)} ${String(count).padStart(6)}`);
}

if (failures.length > 0) {
  console.error(`${failures.length} differences\n${failures.slice(0, 20).join("\n")}`);
  process.exitCode = 1;
} else {
  console.log("JavaScript and Java agree.");
}
