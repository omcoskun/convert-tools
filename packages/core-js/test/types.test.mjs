// The .d.ts files are written by hand and the repository has no TypeScript.
// These checks keep them in step with the code: the same exports, the same
// parameters, the same literals, and results of exactly the declared shape.

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseSync } from "@babel/core";
import * as main from "@omcoskun/convert-tools";
import * as turkiye from "@omcoskun/convert-tools/turkiye";
import { literals, mismatches, readDeclarations, scopeOf } from "./support/declarations.mjs";

const PACKAGE = new URL("../", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("package.json", PACKAGE), "utf8"));
const entries = Object.entries(manifest.exports).filter(([, target]) => typeof target === "object");
const root = readDeclarations(new URL("src/index.d.ts", PACKAGE));
const turkiyeTypes = readDeclarations(new URL("src/turkiye/index.d.ts", PACKAGE));
// Everything of the main entry point and of "/turkiye", which it leaves out.
const library = { ...main, ...turkiye };
const declaredOf = (name) => root.values.get(name) ?? turkiyeTypes.values.get(name);
const SCOPE = { types: root.types, bound: new Map() };
const named = (name) => literals({ type: "TSTypeReference", typeName: { name } }, SCOPE);
const sorted = (values) => [...values].sort();

// These also take one object instead of latitude and longitude.
const NAMED_POINT = { encodeMgrs: 2, encodeGars: 1, encodeGeoref: 2, utmUpsForward: 1, geodeticToEcef: 1 };

test("package.json names the types first, for import and for require", () => {
  assert.equal(entries.length, 5);
  for (const [name, target] of entries) {
    for (const [condition, start] of [["import", "./src/"], ["require", "./dist/cjs/"]]) {
      assert.deepEqual(Object.keys(target[condition]), ["types", "default"], `${name} ${condition}`);
      const { types, default: code } = target[condition];
      assert.ok(code.startsWith(start) && code.endsWith(".js"), code);
      assert.equal(types, code.replace(/\.js$/, ".d.ts"));
      // dist/cjs is a build output: its .d.ts files are copies of those in src.
      assert.ok(existsSync(new URL(types.replace("./dist/cjs/", "./src/"), PACKAGE)), types);
    }
  }
  assert.equal(manifest.types, "./src/index.d.ts");
});

test("every entry point declares exactly what it exports", async () => {
  for (const [name, target] of entries) {
    const run = await import(new URL(target.import.default, PACKAGE));
    const declared = readDeclarations(new URL(target.import.types, PACKAGE));
    assert.deepEqual(sorted(declared.values.keys()), sorted(Object.keys(run)), name);
  }
});

test("functions declare the parameters they have", () => {
  for (const [name, value] of Object.entries(library)) {
    const declared = declaredOf(name);
    if (typeof value !== "function") {
      assert.ok(!declared.some((node) => node.type === "TSDeclareFunction"), name);
      continue;
    }
    if (name === "ConvertToolsError") {
      const { params } = declared[0].body.body.find((member) => member.kind === "constructor");
      assert.deepEqual(params.map((p) => !!p.optional), [false, false]);
      continue;
    }
    const { params } = parseSync(`(${value})`, { babelrc: false, configFile: false }).program.body[0].expression;
    const shape = ({ params: list }) => [list.filter((p) => !p.optional).length, list.length];
    const own = JSON.stringify([value.length, params.length]);
    const point = JSON.stringify([1, NAMED_POINT[name]]);
    const shapes = declared.map((node) => JSON.stringify(shape(node)));
    assert.ok(shapes.includes(own), `${name}: ${shapes}, the function has ${own}`);
    for (const other of shapes) assert.ok(other === own || (name in NAMED_POINT && other === point), `${name}: ${other}`);
    if (name in NAMED_POINT) assert.ok(shapes.includes(point), `${name} with a point`);
  }
});

test("unions of literals name every value there is", () => {
  assert.deepEqual(sorted(named("ErrorCode")), sorted(library.ERROR_CODES));
  assert.equal(named("ErrorCode").length, 26);
  assert.deepEqual(sorted(named("CrsCode")), sorted(library.SUPPORTED_CRS_CODES));
  const definitions = library.SUPPORTED_CRS_CODES.map(library.getCrs);
  assert.deepEqual(sorted(named("CrsKind")), sorted(new Set(definitions.map((crs) => crs.kind))));
  assert.deepEqual(sorted(named("CrsAxis").filter((axis, i, all) => all.indexOf(axis) === i)), sorted(new Set(definitions.flatMap((crs) => crs.axes))));
  assert.deepEqual(sorted(named("UnitCategoryId")), sorted(library.UNIT_CATEGORIES.map((category) => category.id)));
  assert.deepEqual(sorted(named("LengthUnitId")), sorted(library.getCategory("length").units.map((unit) => unit.id)));
  assert.deepEqual(sorted(named("AngleUnitId")), sorted(library.getCategory("angle").units.map((unit) => unit.id)));
  assert.deepEqual(sorted(named("TurkiyeCrsCode")), sorted(library.TURKIYE_CRS_CODES));
  const codesOf = (kind) => library.TURKIYE_CRS_CODES.filter((code) => library.getTurkiyeCrs(code).kind === kind);
  assert.deepEqual(sorted(named("TurkiyeProjectedCode")), sorted(codesOf("projected")));
});

const P = { latitude: 39.933365, longitude: 32.859742 };
const Q = { latitude: 41, longitude: 29 };
const E3 = { ellipsoid: { a: 3, b: 2, c: 1 } };
const [B1, B2] = [{ beta: 10, omega: 20 }, { beta: -30, omega: 40 }];
// At least one result of every function.
const RESULTS = {
  convertLength: () => [library.convertLength("1", "mile", "metre"), library.convertLength("1", "metre", "mile")],
  convertUnits: () => [library.convertUnits("1", "length", "foot", "metre", 3), library.convertUnits("1", "angle", "gon", "degree")],
  convertToAll: () => [library.convertToAll("1", "length", "mile"), library.convertToAll("1", "angle", "turn")],
  formatRational: () => [library.formatRational("0.5")],
  getCategory: () => [library.getCategory("length"), library.getCategory("angle"), library.getCategory("x")],
  getUnit: () => [library.getUnit(library.getCategory("length"), "metre"), library.getUnit(undefined, "metre")],
  parseDecimal: () => [library.parseDecimal("0.5")],
  rationalToJson: () => [library.rationalToJson([1, 3])],
  toRational: () => [library.toRational({ numerator: "1", denominator: "3" })],
  coordinateResults: () => [
    P, library.fromMgrs("36SVK88"), library.fromUtmUps(0, "N", 2e6, 2e6), library.fromGars("426LV"), library.fromGeoref("QJCK"),
  ].map((point) => library.coordinateResults(point, 3)),
  fromDecimalDegrees: () => [library.fromDecimalDegrees("39,9", 32)],
  fromDms: () => [library.fromDms("39 56 0 N", "32 51 35 E"), library.fromDms(39.9, 32.8)],
  fromDdm: () => [library.fromDdm("39 56.5 N", "32 51.5 E")],
  fromNmea: () => [library.fromNmea("3956.0019N", "03251.5845E")],
  fromGars: () => [library.fromGars("426LV24")],
  fromGeoref: () => [library.fromGeoref("QJCK5158")],
  fromMgrs: () => [library.fromMgrs("36SVK88")],
  fromUtmBand: () => [library.fromUtmBand(36, "S", 500000, 4420370)],
  fromUtmText: () => [library.fromUtmText("36N 500000 4420370")],
  fromUtmUps: () => [library.fromUtmUps("36", "N", "500000", 4420370)],
  formatDms: () => [library.formatDms(39.9, "latitude")],
  formatDdm: () => [library.formatDdm(39.9, "latitude", 2)],
  formatNmea: () => [library.formatNmea(39.9, "latitude")],
  parseNmea: () => [library.parseNmea("3956.0019N", "latitude")],
  encodeMgrs: () => [library.encodeMgrs(P), library.encodeMgrs(39, 32, 2)],
  encodeMgrsFromUtmUps: () => [library.encodeMgrsFromUtmUps(36, true, 5e5, "4420370")],
  decodeMgrs: () => [0, 1, 2, 3, 4, 5].map((p) => library.decodeMgrs(library.encodeMgrs(P, p), p % 2 === 0)),
  encodeGars: () => [library.encodeGars(P)],
  decodeGars: () => ["426LV", "426LV2", "426LV24"].map((code) => library.decodeGars(code)),
  encodeGeoref: () => [library.encodeGeoref(P, 2)],
  decodeGeoref: () => [0, 1, 2, 3, 4, 5].map((p) => library.decodeGeoref(library.encodeGeoref(P, p))),
  utmUpsForward: () => [library.utmUpsForward(P), library.utmUpsForward(89, 32)],
  gridFactors: () => [library.gridFactors(P), library.gridFactors({ latitude: 89, longitude: 32 }, { zone: 0 })],
  createLocalFrame: () => [library.createLocalFrame({ ...P, height: 900 })],
  getTurkiyeCrs: () => library.TURKIYE_CRS_CODES.map(library.getTurkiyeCrs),
  transformTurkiyePoint: () => library.TURKIYE_CRS_CODES.flatMap((target) => {
    const crs = library.getTurkiyeCrs(target).datum === "European Datum 1950" ? "EPSG:4230" : target < "EPSG:5" ? "EPSG:5251" : "EPSG:4979";
    // The place must lie in the zone where the easting has the zone number.
    const zone = /Gauss-Kruger zone (\d+)$/.exec(library.getTurkiyeCrs(target).name)?.[1];
    const longitude = zone === undefined ? P.longitude : Math.min(3 * zone, 44.5);
    const point = library.transformTurkiyePoint({ crs, ...P, longitude, ...(crs === "EPSG:4230" ? {} : { height: "10" }) }, target);
    return [point, library.transformTurkiyePoint(point, target)];
  }),
  utmUpsInverse: () => [library.utmUpsInverse(36, true, 5e5, 4e6, { latitudeLimit: false })],
  geodeticToEcef: () => [library.geodeticToEcef({ ...P, height: "1" })],
  ecefToGeodetic: () => [library.ecefToGeodetic(1e6, "2000000", 3e6)],
  transformPoint: () => [4326, 4978, 4979, 3857, 5041, 32636].map((crs) =>
    library.transformPoint({ crs: 4979, latitude: 61, longitude: 32, height: 5 }, crs)),
  transformCrs: () => [library.transformCrs(4326, "3857", 1, "2")],
  normalizeEpsg: () => library.SUPPORTED_CRS_CODES.filter((code) => !code.includes("497")).map(library.normalizeEpsg),
  isSupportedCrs: () => [library.isSupportedCrs(null)],
  getCrs: () => library.SUPPORTED_CRS_CODES.map(library.getCrs),
  inverseGeodesic: () => [library.inverseGeodesic(P, Q), library.inverseGeodesic(P, P), library.inverseGeodesic(P, Q, { ellipsoid: { a: 6378388, f: 1 / 297 } })],
  directGeodesic: () => [library.directGeodesic(P, "10", 1000)],
  measureGeodesicPolyline: () => [library.measureGeodesicPolyline([P, Q, Q]), library.measureGeodesicPolyline([])],
  sampleGeodesicPath: () => [library.sampleGeodesicPath(P, Q), library.sampleGeodesicPath(P, P, { maxPoints: 5 })],
  triaxialToCartesian: () => [library.triaxialToCartesian(B1, E3)],
  cartesianToTriaxial: () => [library.cartesianToTriaxial({ x: 1, y: "2", z: 3 }, E3)],
  inverseTriaxialGeodesic: () => [library.inverseTriaxialGeodesic(B1, B2, E3), library.inverseTriaxialGeodesic(B1, B1, E3)],
  directTriaxialGeodesic: () => [library.directTriaxialGeodesic(B1, 45, 1, E3)],
};

test("results have exactly the declared shape, readonly where they are frozen", () => {
  const found = [];
  for (const [name, value] of Object.entries(library)) {
    if (name === "ConvertToolsError") continue;
    const declared = declaredOf(name);
    if (typeof value !== "function") {
      found.push(...mismatches(value, declared[0], SCOPE, name));
      continue;
    }
    assert.ok(name in RESULTS, `RESULTS has no call of ${name}`);
    for (const result of RESULTS[name]()) {
      const attempts = declared.map((node) => mismatches(result, node.returnType.typeAnnotation, scopeOf(node, root.types), name));
      found.push(...attempts.sort((a, b) => a.length - b.length)[0]);
    }
  }
  assert.deepEqual(found.slice(0, 20), []);
  const error = new library.ConvertToolsError("INVALID_NUMBER", "x");
  const fields = root.values.get("ConvertToolsError")[0].body.body.filter((member) => member.type === "ClassProperty");
  assert.deepEqual(sorted(fields.map((field) => field.key.name)), sorted(Object.keys(error)));
  for (const field of fields) assert.deepEqual(mismatches(error[field.key.name], field.typeAnnotation.typeAnnotation, SCOPE, field.key.name), []);
});

test("the methods of a local frame take and return what is declared", () => {
  const frame = library.createLocalFrame({ ...P, height: 900 });
  const members = root.types.get("LocalFrame").body.body;
  assert.deepEqual(members.map((member) => member.key.name), Object.keys(frame));
  const place = { ...Q, height: 100 };
  const enu = frame.toEnu(place);
  const inputs = {
    toEnu: place, toNed: place, fromEnu: enu, enuToEcef: enu, fromNed: frame.toNed(place), nedToEcef: frame.toNed(place),
    ecefToEnu: library.geodeticToEcef(Q), ecefToNed: library.geodeticToEcef(Q),
  };
  for (const { key: { name }, typeAnnotation: { typeAnnotation: type } } of members.slice(1)) {
    assert.equal(type.type, "TSFunctionType", name);
    assert.equal(type.parameters.length, frame[name].length, name);
    assert.deepEqual(mismatches(frame[name](inputs[name]), type.typeAnnotation.typeAnnotation, SCOPE, name), []);
  }
});

test("the comparison finds a wrong declaration", () => {
  const type = (name) => ({ type: "TSTypeReference", typeName: { name } });
  const good = library.inverseGeodesic(P, Q);
  const check = (value, name) => mismatches(value, type(name), SCOPE).length;
  assert.equal(check(good, "GeodesicResult"), 0);
  assert.ok(check({ ...good }, "GeodesicResult") > 0, "not frozen");
  assert.ok(check(Object.freeze({ ...good, extra: 1 }), "GeodesicResult") > 0);
  assert.ok(check(Object.freeze({ ...good, initialBearingDegrees: null }), "GeodesicResult") > 0);
  const incomplete = { ...good };
  delete incomplete.solver;
  assert.equal(check(Object.freeze(incomplete), "GeodesicResult"), 1);
  assert.ok(check(library.decodeGars("426LV24"), "GeorefCell") > 0);
  assert.ok(check("EPSG:32661", "CrsCode") > 0);
  const tm = library.transformTurkiyePoint({ crs: 4326, ...P }, 5255);
  assert.equal(check(tm, "TurkiyePoint"), 0);
  assert.ok(check({ ...tm, accuracyMetres: 0 }, "TurkiyePoint") > 0);
  assert.ok(check({ ...tm, crs: "EPSG:4326" }, "TurkiyePoint") > 0);
  assert.ok(check({ ...tm, latitude: 1 }, "TurkiyePoint") > 0);
});

// A point literal with crs has to compile where the function reads it. Where it
// does not, as in the geodesic functions, the type does not offer it.
test("a point type has crs where the function reads it, and only there", () => {
  const has = (name, key) => {
    const { body, extends: parents } = root.types.get(name);
    return body.body.some((member) => member.key.name === key) || (parents ?? []).some(({ expression }) => has(expression.name, key));
  };
  const frame = library.createLocalFrame({ ...P, height: 900 });
  const position = { ...P, height: 1, ...library.geodeticToEcef(P), crs: "EPSG:4230" };
  const methods = root.types.get("LocalFrame").body.body.filter(({ key }) => /^to|^ecefTo/.test(key.name));
  const calls = [
    ...[...Object.keys(NAMED_POINT), "coordinateResults", "gridFactors", "createLocalFrame", "directGeodesic"]
      .map((name) => [name, declaredOf(name)[0].params[0], library[name]]),
    ...methods.map(({ key: { name }, typeAnnotation }) => [name, typeAnnotation.typeAnnotation.parameters[0], frame[name]]),
  ];
  assert.equal(calls.length, 13);
  for (const [name, { typeAnnotation }, call] of calls) {
    const type = typeAnnotation.typeAnnotation.typeName.name;
    let reads = false;
    try {
      call(position, ...(name === "directGeodesic" ? [0, 1] : []));
    } catch (error) {
      assert.equal(error.code, "UNSUPPORTED_CRS", name);
      reads = true;
    }
    assert.equal(reads, name !== "directGeodesic", name);
    assert.equal(has(type, "crs"), reads, `${name}: ${type}`);
  }
});

test("the examples in the declarations run", () => {
  let count = 0;
  for (const file of ["src/geodesy/index.d.ts", "src/units/index.d.ts", "src/turkiye/index.d.ts"]) {
    for (const [comment] of readFileSync(new URL(file, PACKAGE), "utf8").matchAll(/\/\*\*[^]*?\*\//g)) {
      const [, example] = /@example([^]*)\*\/$/.exec(comment) ?? [];
      if (example === undefined) continue;
      const code = example.replace(/^\s*\* ?/gm, "").trim();
      new Function(...Object.keys(library), code)(...Object.values(library));
      count += 1;
    }
  }
  assert.ok(count >= 6, String(count));
});

test("JSDoc refers to types that exist", () => {
  const source = fileURLToPath(new URL("src/", PACKAGE));
  const missing = [];
  let count = 0;
  for (const name of readdirSync(source, { recursive: true }).filter((file) => file.endsWith(".js"))) {
    const file = path.join(source, name);
    for (const [, target, type] of readFileSync(file, "utf8").matchAll(/import\("([^"]+\/(?:types|errors)\.js)"\)\.(\w+)/g)) {
      count += 1;
      const declared = path.join(path.dirname(file), target).replace(/\.js$/, ".d.ts");
      const known = existsSync(declared) ? readDeclarations(pathToFileURL(declared)) : { types: new Map(), values: new Map() };
      if (!known.types.has(type) && !known.values.has(type)) missing.push(`${name}: ${type} in ${target}`);
    }
  }
  assert.ok(count > 50, String(count));
  assert.deepEqual(missing, []);
});
