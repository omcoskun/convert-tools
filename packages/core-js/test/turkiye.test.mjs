// The entry point "/turkiye": TUREF, ED50 and WGS 84 in Türkiye. Reference:
// PROJ 9.9.0 with the EPSG dataset v13.102; see contracts/README.md.

import assert from "node:assert/strict";
import test from "node:test";
import * as root from "@omcoskun/convert-tools";
import * as geodesy from "@omcoskun/convert-tools/geodesy";
import * as turkiye from "@omcoskun/convert-tools/turkiye";
import { readCsv, readVectors, unescapeCell } from "./support/vectors.mjs";

const { TURKIYE_CRS_CODES, getTurkiyeCrs, transformTurkiyePoint } = turkiye;
const WGS84_CODES = ["EPSG:4326", "EPSG:4978", "EPSG:4979"];
const contract = readCsv(new URL("../../../contracts/turkiye-crs.csv", import.meta.url));
const ankara = { latitude: 39.933365, longitude: 32.859742 };
const ankara3d = { ...ankara, height: 938.25 };

const thrown = (run) => {
  try {
    run();
  } catch (error) {
    return error;
  }
  return { code: "accepted", message: "" };
};
const codeOf = (point, target) => thrown(() => transformTurkiyePoint(point, target)).code;
const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual}, expected ${expected}`);
/** The number at the start of every easting of a code, or 0. */
const zoneNumberOf = (code) => Number(/Gauss-Kruger zone (\d+)$/.exec(getTurkiyeCrs(code).name)?.[1] ?? 0);
/** Whether a code can hold a place: with a zone number, 500 km from its meridian. */
const reaches = (code, longitude) => zoneNumberOf(code) === 0 || Math.abs(longitude - 3 * zoneNumberOf(code)) < 5.7;
/** The result without what it says about the transformation. */
const positionOf = (result) => {
  const point = { ...result };
  delete point.operation;
  delete point.accuracyMetres;
  return point;
};

test("the module is an entry point of its own", () => {
  assert.deepEqual(Object.keys(turkiye).sort(), [
    "ConvertToolsError", "ERROR_CODES", "TURKIYE_CRS_CODES", "getTurkiyeCrs", "transformTurkiyePoint",
  ]);
  for (const name of ["TURKIYE_CRS_CODES", "getTurkiyeCrs", "transformTurkiyePoint"]) {
    assert.ok(!(name in root) && !(name in geodesy), name);
  }
  assert.equal(turkiye.ConvertToolsError, root.ConvertToolsError);
  // Nothing new in the general catalogue.
  assert.equal(root.isSupportedCrs(5254), false);
});

test("the codes and their descriptions are those of contracts/turkiye-crs.csv", () => {
  const expected = [...contract.map((row) => row.code), ...WGS84_CODES];
  expected.sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)));
  assert.deepEqual(TURKIYE_CRS_CODES, expected);
  assert.equal(TURKIYE_CRS_CODES.length, 39);
  assert.ok(Object.isFrozen(TURKIYE_CRS_CODES));
  for (const row of contract) {
    const crs = getTurkiyeCrs(row.code);
    assert.deepEqual(crs, {
      code: row.code,
      name: unescapeCell(row.name),
      kind: row.kind,
      axes: row.axes.split(" "),
      unit: unescapeCell(row.unit),
      datum: row.datum,
      areaOfUse: { west: Number(row.west), south: Number(row.south), east: Number(row.east), north: Number(row.north) },
    });
    assert.deepEqual(Object.keys(crs), Object.keys(root.getCrs(4326)));
    assert.ok(Object.isFrozen(crs) && Object.isFrozen(crs.axes) && Object.isFrozen(crs.areaOfUse));
    const number = row.code.slice(5);
    for (const spelling of [number, Number(number), ` epsg:${number} `]) assert.equal(getTurkiyeCrs(spelling), crs);
  }
  for (const code of WGS84_CODES) assert.equal(getTurkiyeCrs(code), root.getCrs(code));
  for (const value of ["EPSG:32636", 3857, 5260, "TUREF", "", null, undefined, {}, Symbol("x"), 4326.5]) {
    assert.equal(thrown(() => getTurkiyeCrs(value)).code, "UNSUPPORTED_CRS", String(value));
  }
});

test("all 32 projections agree with PROJ in both directions", () => {
  const count = { forward: 0, inverse: 0 };
  for (const row of readVectors("turkiye-tm.csv")) {
    const tolerance = Number(row.tolerance_metres);
    const base = row.crs.startsWith("EPSG:52") ? "EPSG:5252" : "EPSG:4230";
    count[row.direction] += 1;
    if (row.direction === "forward") {
      const { latitude, longitude } = row;
      const result = transformTurkiyePoint({ crs: base, latitude, longitude }, row.crs);
      near(result.easting, Number(row.expected_easting), tolerance, `${row.id} easting`);
      near(result.northing, Number(row.expected_northing), tolerance, `${row.id} northing`);
      assert.deepEqual([result.crs, result.operation, result.accuracyMetres], [row.crs, null, 0]);
      // Straight on to another projection of the datum, and back.
      const other = base === "EPSG:5252" ? 5256 : 23036;
      const back = transformTurkiyePoint(transformTurkiyePoint(result, other), row.crs);
      near(back.easting, result.easting, 2e-8, row.id);
      near(back.northing, result.northing, 2e-8, row.id);
    } else {
      const { easting, northing } = row;
      const result = transformTurkiyePoint({ crs: row.crs, northing, easting: Number(easting) }, base);
      const metres = Math.hypot(
        (result.latitude - Number(row.expected_latitude)) * 111700,
        (result.longitude - Number(row.expected_longitude)) * 111700 * Math.cos((result.latitude * Math.PI) / 180),
      );
      assert.ok(metres <= tolerance, `${row.id}: ${metres}`);
    }
  }
  assert.deepEqual(count, { forward: 1779, inverse: 1770 });
});

test("a result has the axes in EPSG's order, then the operation, and can go in again", () => {
  for (const source of TURKIYE_CRS_CODES) {
    const ed50 = getTurkiyeCrs(source).datum === "European Datum 1950";
    const longitude = zoneNumberOf(source) === 0 ? ankara.longitude : Math.min(3 * zoneNumberOf(source), 44.5);
    const start = ed50 ? { crs: "EPSG:4230", ...ankara, longitude } : { crs: "EPSG:4979", ...ankara3d, longitude };
    const point = transformTurkiyePoint(start, source);
    assert.deepEqual(Object.keys(point), ["crs", ...getTurkiyeCrs(source).axes, "operation", "accuracyMetres"], source);
    for (const target of TURKIYE_CRS_CODES) {
      const { datum, kind } = getTurkiyeCrs(target);
      const related = ed50 === (datum === "European Datum 1950");
      const has3d = (crs) => ["geocentric", "geographic3D"].includes(crs.kind);
      const expected = !related ? "UNSUPPORTED_CRS"
        : has3d({ kind }) && !has3d(getTurkiyeCrs(source)) ? "INVALID_ARGUMENT"
          : reaches(target, longitude) ? "accepted" : "OUTSIDE_CRS_DOMAIN";
      assert.equal(codeOf(point, target), expected, `${source} ${target}`);
      if (expected !== "accepted") continue;
      const result = transformTurkiyePoint(point, target);
      const oneDatum = datum === getTurkiyeCrs(source).datum;
      assert.equal(result.crs, target);
      assert.equal(result.operation, oneDatum ? null : "EPSG:5261", `${source} ${target}`);
      assert.equal(result.accuracyMetres, oneDatum ? 0 : 1);
      if (source === target) assert.deepEqual(positionOf(result), positionOf(point));
      if (kind === "geographic") {
        near(result.latitude, ankara.latitude, 1e-12, `${source} ${target}`);
        near(result.longitude, longitude, 1e-12, `${source} ${target}`);
      }
    }
  }
});

test("TUREF and WGS 84 are taken as equal, EPSG:5261", () => {
  const null5261 = { operation: "EPSG:5261", accuracyMetres: 1 };
  assert.deepEqual(transformTurkiyePoint({ crs: 4326, ...ankara }, 5252), { crs: "EPSG:5252", ...ankara, ...null5261 });
  assert.deepEqual(transformTurkiyePoint({ crs: 5251, ...ankara3d }, 4979), { crs: "EPSG:4979", ...ankara3d, ...null5261 });
  const xyz = { x: 4114477.257703843, y: 2657675.675788284, z: 4072917.295754749 };
  assert.deepEqual(transformTurkiyePoint({ crs: 5250, ...xyz }, 4978), { crs: "EPSG:4978", ...xyz, ...null5261 });
  assert.deepEqual(transformTurkiyePoint({ crs: 4978, ...xyz }, 5250), { crs: "EPSG:5250", ...xyz, ...null5261 });
  // `echo "39.933365 32.859742" | cs2cs -f %.9f EPSG:4326 EPSG:5255`
  const tm33 = transformTurkiyePoint({ crs: "EPSG:4326", ...ankara }, "EPSG:5255");
  near(tm33.northing, 4422139.699403518, 1e-8, "northing");
  near(tm33.easting, 488011.192259061, 1e-8, "easting");
  assert.equal(tm33.operation, "EPSG:5261");
  // `... EPSG:4230 EPSG:23036`: the same numbers on another ellipsoid.
  const utm = transformTurkiyePoint({ crs: 4230, ...ankara }, 23036);
  near(utm.easting, 488015.446131513, 1e-8, "easting");
  near(utm.northing, 4420446.532141732, 1e-8, "northing");
});

test("TUREF x, y, z are those of GRS 80", () => {
  // `echo "39.933365 32.859742 938.25" | CartConvert -e 6378137 1/298.257222101 -p 9`
  const expected = { x: 4114477.257731684, y: 2657675.675806267, z: 4072917.295648003 };
  for (const crs of [5251, 4979]) {
    const result = transformTurkiyePoint({ crs, ...ankara3d }, 5250);
    for (const axis of ["x", "y", "z"]) near(result[axis], expected[axis], 1e-8, `${crs} ${axis}`);
  }
  const back = transformTurkiyePoint({ crs: 5250, ...expected }, 5251);
  near(back.latitude, ankara.latitude, 1e-13, "latitude");
  near(back.longitude, ankara.longitude, 1e-13, "longitude");
  near(back.height, 938.25, 1e-8, "height");
  // There and back over the other datum gives the same position.
  const cartesian = transformTurkiyePoint({ crs: 5251, ...ankara3d }, 4978);
  const { x, y, z } = root.geodeticToEcef(ankara3d);
  assert.deepEqual(positionOf(cartesian), { crs: "EPSG:4978", x, y, z });
  near(transformTurkiyePoint(cartesian, 5251).height, 938.25, 1e-8, "height");
});

test("ED50 is not connected with another datum, and the message says why", () => {
  const { code, message } = thrown(() => transformTurkiyePoint({ crs: 23036, easting: 488015, northing: 4420446 }, 4326));
  assert.equal(code, "UNSUPPORTED_CRS");
  assert.match(message, /ED50/);
  assert.match(message, /2 m/);
  assert.match(message, /on purpose/);
  assert.equal(codeOf({ crs: 5254, easting: 488015, northing: 4420446 }, 2320), "UNSUPPORTED_CRS");
  // Also when the target could not be reached for another reason.
  assert.equal(codeOf({ crs: 4230, ...ankara }, 4979), "UNSUPPORTED_CRS");
});

test("TUREF / UTM has no EPSG code and is not relabelled", () => {
  for (const code of [32635, 32636, 32637, 32638]) {
    const { code: error, message } = thrown(() => transformTurkiyePoint({ crs: 5252, ...ankara }, code));
    assert.equal(error, "UNSUPPORTED_CRS");
    assert.match(message, /TUREF \/ UTM has no EPSG code/);
    assert.match(message, /WGS 84/);
  }
  assert.equal(codeOf({ crs: 32636, easting: 488015, northing: 4420370 }, 5252), "UNSUPPORTED_CRS");
  assert.equal(codeOf({ crs: 5252, ...ankara }, 3857), "UNSUPPORTED_CRS");
});

test("a position outside Türkiye is refused, and so are swapped axes", () => {
  const outside = "OUTSIDE_CRS_DOMAIN";
  const cases = [
    [{ crs: 5252, latitude: 32.859742, longitude: 39.933365 }, 5254, outside],
    [{ crs: 5252, latitude: 34.19999, longitude: 33 }, 5254, outside],
    [{ crs: 5252, latitude: 43.45001, longitude: 33 }, 5252, outside],
    [{ crs: 4230, latitude: 39, longitude: 25.61999 }, 23035, outside],
    [{ crs: 4979, latitude: 39, longitude: 44.83001, height: 0 }, 5250, outside],
    [{ crs: 5252, latitude: 91, longitude: 33 }, 5254, "LATITUDE_OUT_OF_RANGE"],
    [{ crs: 5252, latitude: 39, longitude: 181 }, 5254, "LONGITUDE_OUT_OF_RANGE"],
    // Northing and easting swapped, the zone number missing or too much.
    [{ crs: 5255, easting: 4422139.7, northing: 488011.2 }, 5252, outside],
    [{ crs: 5271, easting: 488011.2, northing: 4422139.7 }, 5252, outside],
    [{ crs: 5255, easting: 11488011.2, northing: 4422139.7 }, 5252, outside],
    [{ crs: 5271, easting: 4422139.7, northing: 11488011.2 }, 5252, outside],
    // Where the inverse series repeats, it must not find a place in Türkiye.
    [{ crs: 5255, easting: 488011.2, northing: 4422139.7 + 40007862.9 }, 5252, outside],
    [{ crs: 5255, easting: 488011.2, northing: 20003931.5 - 4422139.7 }, 5252, outside],
    [{ crs: 5255, easting: 488011.2, northing: -4422139.7 }, 5252, outside],
    [{ crs: 5255, easting: 1e12, northing: 1e12 }, 5252, outside],
    [{ crs: 5255, easting: 1e300, northing: -1e300 }, 5255, outside],
    // ECEF in kilometres, with x and y swapped, and the centre of the Earth.
    [{ crs: 5250, x: 4114.477, y: 2657.675, z: 4072.917 }, 5252, outside],
    [{ crs: 5250, x: 2657675, y: 4114477, z: 4072917 }, 5250, outside],
    [{ crs: 4978, x: 0, y: 0, z: 0 }, 5251, outside],
  ];
  for (const [point, target, expected] of cases) assert.equal(codeOf(point, target), expected, JSON.stringify(point));
});

test("the four corners are inside, also after the rounding of grid coordinates", () => {
  for (const latitude of [34.2, 43.45]) {
    for (const longitude of [25.62, 44.83]) {
      for (const target of TURKIYE_CRS_CODES) {
        const { kind, datum } = getTurkiyeCrs(target);
        if (kind !== "projected" || !reaches(target, longitude)) continue;
        const base = datum === "European Datum 1950" ? 4230 : 5252;
        const { easting, northing } = transformTurkiyePoint({ crs: base, latitude, longitude }, target);
        for (const digits of [3, 9]) {
          const point = { crs: target, easting: easting.toFixed(digits), northing: northing.toFixed(digits) };
          assert.equal(codeOf(point, base), "accepted", `${latitude} ${longitude} ${target} ${digits}`);
          const back = transformTurkiyePoint(point, base);
          assert.equal(codeOf(back, target), "accepted");
        }
      }
    }
  }
});

test("heights: 3D to 2D drops it, 2D to 3D and a point far below are refused", () => {
  assert.deepEqual(positionOf(transformTurkiyePoint({ crs: 5251, ...ankara3d }, 5252)), { crs: "EPSG:5252", ...ankara });
  for (const [source, hint] of [[5252, /EPSG:5251/], [4326, /EPSG:4979/]]) {
    const { code, message } = thrown(() => transformTurkiyePoint({ crs: source, ...ankara }, 5250));
    assert.equal(code, "INVALID_ARGUMENT");
    assert.match(message, hint);
  }
  const deep = { crs: 5251, ...ankara, height: -100001 };
  assert.equal(codeOf(deep, 5252), "OUTSIDE_CRS_DOMAIN");
  assert.equal(codeOf(deep, 5255), "OUTSIDE_CRS_DOMAIN");
  assert.equal(codeOf(transformTurkiyePoint(deep, 5250), 4326), "OUTSIDE_CRS_DOMAIN");
  assert.equal(codeOf(deep, 5250), "accepted");
  assert.equal(codeOf({ ...deep, height: -100000 }, 5252), "accepted");
});

test("the point is checked as by transformPoint", () => {
  const tm = { crs: "EPSG:5255", northing: 4422139.7, easting: 488011.2 };
  for (const [point, target, expected] of [
    [undefined, 5252, "INVALID_ARGUMENT"], [null, 5252, "INVALID_ARGUMENT"], [[39, 32], 5252, "INVALID_ARGUMENT"], ["x", 5252, "INVALID_ARGUMENT"],
    [ankara, 5252, "INVALID_ARGUMENT"], [{ crs: 9999, ...ankara }, 5252, "UNSUPPORTED_CRS"], [{ crs: null, ...ankara }, 5252, "UNSUPPORTED_CRS"],
    [{ crs: 5252, ...ankara3d }, 5255, "INVALID_ARGUMENT"], [{ crs: 5251, ...ankara }, 5255, "INVALID_ARGUMENT"],
    [{ crs: 4230, ...ankara3d }, 23036, "INVALID_ARGUMENT"], [{ crs: 5255, ...ankara }, 5252, "INVALID_ARGUMENT"],
    [{ ...tm, latitude: 39 }, 5252, "INVALID_ARGUMENT"], [{ crs: 5255, northing: 4422139.7 }, 5252, "INVALID_ARGUMENT"],
    [{ ...tm, easting: "500,000" }, 5252, "INVALID_NUMBER"], [{ ...tm, easting: NaN }, 5252, "INVALID_NUMBER"], [{ ...tm, northing: null }, 5252, "INVALID_NUMBER"],
    [tm, undefined, "UNSUPPORTED_CRS"], [tm, "TM33", "UNSUPPORTED_CRS"],
  ]) {
    assert.equal(codeOf(point, target), expected, `${JSON.stringify(point)} ${target}`);
  }
  assert.match(thrown(() => transformTurkiyePoint({ crs: 5252, ...ankara3d }, 5255)).message, /EPSG:5251/);
  assert.match(thrown(() => transformTurkiyePoint({ crs: 4230, ...ankara3d }, 23036)).message, /EPSG:4230 .*height/);
  assert.match(thrown(() => transformTurkiyePoint({ crs: 5255, ...ankara }, 5252)).message, /northing and easting/);
  // Text as everywhere, other properties are ignored, the point stays as it was.
  const text = Object.freeze({ crs: "5255", northing: "4422139,7", easting: " 488011.2 ", height: undefined, name: "x" });
  assert.deepEqual(transformTurkiyePoint(text, 5252), transformTurkiyePoint(tm, 5252));
});

// EPSG:5269 to 5275 and 2206 to 2212 write the zone number before the easting.
// Under the code of a neighbouring zone, half of such eastings would be a place
// in Türkiye about 740 km away.
test("an easting must start with the zone number of its code", () => {
  let refused = 0;
  for (const [first, geographic] of [[5269, 5252], [2206, 4230]]) {
    for (let zone = 9; zone <= 15; zone += 1) {
      const code = first + zone - 9;
      const longitude = Math.min(3 * zone, 44.5);
      const point = transformTurkiyePoint({ crs: geographic, latitude: 39, longitude }, code);
      assert.equal(Math.floor(point.easting / 1e6), zone);
      near(transformTurkiyePoint(point, geographic).longitude, longitude, 1e-12, `zone ${zone}`);
      for (let other = 9; other <= 15; other += 1) {
        if (other === zone) continue;
        const error = thrown(() => transformTurkiyePoint({ ...point, crs: first + other - 9 }, geographic));
        assert.equal(error.code, "OUTSIDE_CRS_DOMAIN", `zone ${zone} read as ${other}`);
        assert.match(error.message, new RegExp(`starts with ${other},`));
        refused += 1;
      }
    }
  }
  assert.equal(refused, 84);
  // Writing: 500 km from the central meridian the next number would begin.
  assert.equal(codeOf({ crs: 5252, latitude: 39, longitude: 32.7 }, 5269), "accepted");
  assert.equal(codeOf({ crs: 5252, latitude: 39, longitude: 32.8 }, 5269), "OUTSIDE_CRS_DOMAIN");
  assert.equal(codeOf({ crs: 5252, latitude: 39, longitude: 39.3 }, 5275), "accepted");
  assert.equal(codeOf({ crs: 5252, latitude: 39, longitude: 39.2 }, 5275), "OUTSIDE_CRS_DOMAIN");
  // EPSG:5253 writes no number, so it takes both.
  assert.equal(codeOf({ crs: 5252, latitude: 39, longitude: 32.8 }, 5253), "accepted");
});

test("an easting far beyond Türkiye is refused where the inverse series would come back to it", () => {
  assert.equal(codeOf({ crs: 5253, easting: 24025000, northing: 2900000 }, 5252), "OUTSIDE_CRS_DOMAIN");
});

// The grid of utmUpsForward under a code of ED50 / UTM passes the area check in
// the neighbouring zone too: 6 degrees farther east is still Türkiye.
test("zone and north of a UTM result must be those of the crs", () => {
  const codes = TURKIYE_CRS_CODES.filter((crs) => getTurkiyeCrs(crs).kind === "projected");
  assert.equal(codes.length, 32);
  for (let zone = 35; zone <= 38; zone += 1) {
    const longitude = Math.min(6 * zone - 183, 44.5);
    const { easting, northing } = transformTurkiyePoint({ crs: 4230, latitude: 39, longitude }, 23000 + zone);
    const point = { zone, north: true, easting, northing };
    for (const crs of codes) {
      if (crs === `EPSG:230${zone}`) {
        assert.deepEqual(transformTurkiyePoint({ crs, ...point }, 4230), transformTurkiyePoint({ crs, easting, northing }, 4230));
        continue;
      }
      for (const target of [4230, 5252, crs]) assert.equal(codeOf({ crs, ...point }, target), "INVALID_ARGUMENT", `${zone} as ${crs}`);
    }
    assert.equal(codeOf({ crs: 23000 + zone, ...point, north: false }, 4230), "INVALID_ARGUMENT");
  }
  const wrong = { crs: 23036, zone: 35, north: true, easting: 500000, northing: 4420370 };
  assert.match(thrown(() => transformTurkiyePoint(wrong, 4230)).message, /zone 35 north.*EPSG:23036 is zone 36 north/);
  assert.match(thrown(() => transformTurkiyePoint({ ...wrong, crs: 5255 }, 5252)).message, /zone 35 north.*EPSG:5255/);
  // Text, and points without easting and northing, are not looked at.
  assert.equal(codeOf({ ...wrong, zone: "35S", north: "N" }, 4230), "accepted");
  assert.equal(codeOf({ crs: 5252, ...ankara, zone: 12, north: false }, 4326), "accepted");
});
