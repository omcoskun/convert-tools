// Checks the files of build-turkiye-crs.mjs and generate-projection-vectors.mjs
// without the reference tools: which cases must be there, and facts that hold by
// definition. The values themselves are judged by check_projection_vectors.py.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const CONTRACTS = new URL("../../", import.meta.url);
const AREA = { west: 25.62, south: 34.2, east: 44.83, north: 43.45 };

function readRows(name) {
  const [header, ...lines] = readFileSync(new URL(name, CONTRACTS), "utf8").trim().split("\n");
  const columns = header.split(",");
  const rows = lines.map((line) => {
    const cells = line.split(",");
    assert.equal(cells.length, columns.length, `${name}: ${line}`);
    return Object.fromEntries(columns.map((column, index) => [column, cells[index]]));
  });
  return { header, rows };
}

const range = (first, last) => Array.from({ length: last - first + 1 }, (_, index) => first + index);
const countOf = (rows, match) => rows.filter(match).length;
const uniqueIds = (rows) => assert.equal(new Set(rows.map(({ id }) => id)).size, rows.length, "repeated id");

/** Every cell of `columns` is written with `digits` decimals, or is empty. */
function assertDecimals(rows, columns, digits) {
  const pattern = new RegExp(`^(-?\\d+\\.\\d{${digits}})?$`);
  for (const row of rows) for (const column of columns) assert.match(row[column], pattern, `${row.id} ${column}`);
}

test("turkiye-crs.csv holds the 36 codes with the parameters of their zones", () => {
  const { header, rows } = readRows("turkiye-crs.csv");
  assert.equal(
    header,
    "code,name,kind,axes,unit,datum,base,semi_major_axis,inverse_flattening," +
      "central_meridian,scale,false_easting,false_northing,west,south,east,north",
  );
  const codes = [
    ...range(2206, 2212), ...range(2319, 2325), 4230, ...range(5250, 5259), ...range(5269, 5275),
    ...range(23035, 23038),
  ];
  assert.deepEqual(rows.map(({ code }) => code), codes.map((code) => `EPSG:${code}`));

  const byCode = Object.fromEntries(rows.map((row) => [row.code, row]));
  const zone = (code) => {
    const { central_meridian: meridian, scale, false_easting: east, false_northing: north, axes, base } = byCode[`EPSG:${code}`];
    return [meridian, scale, east, north, axes, base].join("|");
  };
  range(0, 6).forEach((index) => {
    const meridian = 27 + 3 * index;
    const prefixed = (9 + index) * 1000000 + 500000;
    assert.equal(zone(5253 + index), `${meridian}|1|500000|0|northing easting|EPSG:5252`);
    assert.equal(zone(5269 + index), `${meridian}|1|${prefixed}|0|northing easting|EPSG:5252`);
    assert.equal(zone(2319 + index), `${meridian}|1|500000|0|northing easting|EPSG:4230`);
    assert.equal(zone(2206 + index), `${meridian}|1|${prefixed}|0|northing easting|EPSG:4230`);
  });
  range(35, 38).forEach((number) => {
    assert.equal(zone(23000 + number), `${6 * number - 183}|0.9996|500000|0|easting northing|EPSG:4230`);
  });
  for (const row of rows) {
    const ed50 = row.datum === "European Datum 1950";
    assert.ok(ed50 || row.datum === "Turkish National Reference Frame", row.datum);
    assert.equal(row.semi_major_axis, ed50 ? "6378388" : "6378137");
    assert.equal(row.inverse_flattening, ed50 ? "297" : "298.257222101");
    if (row.kind !== "projected") assert.equal(zone(row.code.slice(5)), `||||${row.axes}|`);
  }
  assert.deepEqual(
    [5250, 5251, 5252, 4230].map((code) => byCode[`EPSG:${code}`]).map(({ kind, axes, unit }) => `${kind}|${axes}|${unit}`),
    [
      "geocentric|x y z|metre",
      "geographic3D|latitude longitude height|degree\\u002c metre",
      "geographic|latitude longitude|degree",
      "geographic|latitude longitude|degree",
    ],
  );
  const { west, south, east, north } = byCode["EPSG:5252"];
  assert.deepEqual({ west, south, east, north }, Object.fromEntries(Object.entries(AREA).map(([k, v]) => [k, String(v)])));
});

test("wgs84-proj.csv holds UTM in Türkiye and the world, UPS and ECEF with heights", () => {
  const { header, rows } = readRows("test-vectors/wgs84-proj.csv");
  assert.equal(header, "id,crs,latitude,longitude,height,x,y,z,tolerance_metres");
  uniqueIds(rows);
  const groups = { "utm-turkiye": 300, "utm-world": 200, "ups-north": 50, "ups-south": 50, "ecef-turkiye": 100, "ecef-world": 100 };
  for (const [group, count] of Object.entries(groups)) {
    assert.equal(countOf(rows, ({ id }) => id.startsWith(`${group}-`)), count, group);
  }
  assert.equal(rows.length, 800);
  assertDecimals(rows, ["x", "y", "z"], 9);
  for (const { id, crs, latitude, longitude, height, z } of rows) {
    const [group, place] = id.split("-");
    const zone = Math.floor((Number(longitude) + 180) / 6) + 1;
    const south = latitude.startsWith("-");
    const code = { utm: 32600 + (south ? 100 : 0) + zone, ups: south ? 5042 : 5041, ecef: 4978 }[group];
    assert.equal(crs, `EPSG:${code}`, id);
    assert.deepEqual([height !== "", z !== ""], [group === "ecef", group === "ecef"], id);
    if (place === "turkiye") {
      assert.ok(Number(longitude) >= AREA.west && Number(longitude) <= AREA.east, id);
      assert.ok(Number(latitude) >= AREA.south && Number(latitude) <= AREA.north, id);
    }
  }
});

test("turkiye-tm.csv covers every code in both directions, corners included", () => {
  const { header, rows } = readRows("test-vectors/turkiye-tm.csv");
  assert.equal(
    header,
    "id,direction,crs,latitude,longitude,northing,easting," +
      "expected_northing,expected_easting,expected_latitude,expected_longitude,tolerance_metres",
  );
  uniqueIds(rows);
  const projected = readRows("turkiye-crs.csv").rows.filter(({ kind }) => kind === "projected");
  assert.equal(projected.length, 32);
  assert.deepEqual(new Set(rows.map(({ crs }) => crs)), new Set(projected.map(({ code }) => code)));
  for (const { code, false_easting: falseEasting } of projected) {
    const own = rows.filter(({ crs }) => crs === code);
    // A code whose easting starts with the number of its zone takes only the
    // eastings with that number, up to 500 km from the central meridian.
    const zoneNumber = Math.floor(Number(falseEasting) / 1e6);
    const least = zoneNumber === 0 ? 60 : 36;
    assert.ok(countOf(own, ({ direction }) => direction === "forward") >= least, `${code} forward`);
    assert.ok(countOf(own, ({ direction }) => direction === "inverse") >= least, `${code} inverse`);
    if (zoneNumber > 0) {
      for (const { id, easting, expected_easting: expected } of own) {
        assert.equal(Math.floor(Number(easting || expected) / 1e6), zoneNumber, id);
      }
      continue;
    }
    for (const latitude of [AREA.south, AREA.north]) {
      for (const longitude of [AREA.west, AREA.east]) {
        const corner = (row) => row.latitude === String(latitude) && row.longitude === String(longitude);
        assert.equal(countOf(own, corner), 1, `${code} corner ${latitude} ${longitude}`);
      }
    }
  }
  assertDecimals(rows, ["expected_northing", "expected_easting"], 9);
  assertDecimals(rows, ["expected_latitude", "expected_longitude"], 14);
  for (const row of rows) {
    const forward = row.direction === "forward";
    const filled = [row.latitude, row.longitude, row.expected_northing, row.expected_easting].map((cell) => cell !== "");
    const others = [row.northing, row.easting, row.expected_latitude, row.expected_longitude].map((cell) => cell !== "");
    assert.deepEqual([...filled, ...others], [...Array(4).fill(forward), ...Array(4).fill(!forward)], row.id);
    // The library refuses a position outside the area, so no row may be there,
    // and an inverse result must not lie so close that rounding decides.
    const margin = forward ? 0 : 1e-7;
    const latitude = Number(forward ? row.latitude : row.expected_latitude);
    const longitude = Number(forward ? row.longitude : row.expected_longitude);
    assert.ok(latitude >= AREA.south + margin && latitude <= AREA.north - margin, row.id);
    assert.ok(longitude >= AREA.west + margin && longitude <= AREA.east - margin, row.id);
    // Northing and easting cannot have been swapped.
    const northing = Number(forward ? row.expected_northing : row.northing);
    assert.ok(northing > 3.7e6 && northing < 5.1e6, row.id);
    assert.equal(row.tolerance_metres, "1e-8");
  }
});

test("grid-factors.csv covers standard zones, forced zones, UPS and the poles", () => {
  const { header, rows } = readRows("test-vectors/grid-factors.csv");
  assert.equal(
    header,
    "id,latitude,longitude,zone,expected_zone,expected_hemisphere," +
      "expected_convergence_degrees,expected_scale,tolerance_convergence_degrees,tolerance_scale",
  );
  uniqueIds(rows);
  assert.ok(rows.length >= 2000, `${rows.length} rows`);
  // GeoConvert writes 13 decimals, the projection tools 15.
  assertDecimals(rows, ["expected_convergence_degrees"], "13,15");
  assertDecimals(rows, ["expected_scale"], 15);

  const standard = rows.filter(({ zone }) => zone === "");
  const forced = rows.filter(({ zone }) => zone !== "");
  const zonesOf = (list) => new Set(list.map((row) => Number(row.expected_zone)));
  assert.deepEqual([...zonesOf(standard)].sort((a, b) => a - b), range(0, 60));
  assert.deepEqual([...zonesOf(forced)].sort((a, b) => a - b), range(0, 60));
  assert.ok(forced.every((row) => row.zone === row.expected_zone));
  for (const pole of ["90", "-90"]) {
    assert.ok(countOf(standard, ({ latitude }) => latitude === pole) >= 6, `pole ${pole}`);
    assert.ok(countOf(forced, ({ latitude }) => latitude === pole) >= 1, `forced pole ${pole}`);
  }
  // 32V reaches west to 3 degrees; 32X, 34X and 36X do not exist.
  const zoneAt = (latitude, longitude) =>
    standard.find((row) => row.latitude === latitude && row.longitude === longitude)?.expected_zone;
  assert.equal(zoneAt("60", "3"), "32");
  assert.equal(zoneAt("60", "2.999999999"), "31");
  assert.equal(zoneAt("76", "9"), "33");
  assert.equal(zoneAt("76", "8.999999999"), "31");
  assert.equal(zoneAt("76", "33"), "37");

  for (const row of rows) {
    const latitude = Number(row.latitude);
    const longitude = Number(row.longitude);
    const convergence = Number(row.expected_convergence_degrees);
    const south = latitude < 0 || Object.is(latitude, -0);
    assert.equal(row.expected_hemisphere, south ? "S" : "N", row.id);
    assert.equal(row.tolerance_convergence_degrees, "1e-11");
    assert.equal(row.tolerance_scale, "1e-13");
    if (row.expected_zone === "0") {
      assert.ok(Math.abs(latitude) >= 60, row.id);
      const turn = Math.abs(convergence - (south ? -longitude : longitude)) % 360;
      assert.ok(Math.min(turn, 360 - turn) < 1e-12, row.id);
      if (Math.abs(latitude) === 90) assert.equal(row.expected_scale, "0.994000000000000", row.id);
    } else {
      assert.ok(latitude >= -80.000000001 && latitude <= 84.000000001, row.id);
      const meridian = 6 * Number(row.expected_zone) - 183;
      const east = ((longitude - meridian + 540) % 360) - 180;
      if (east === 0) assert.equal(row.expected_scale, "0.999600000000000", row.id);
      if (east === 0 || latitude === 0) assert.equal(Math.abs(convergence), 0, row.id);
      else if (Math.abs(latitude) > 1e-6 && Math.abs(east) > 1e-6) {
        assert.equal(Math.sign(convergence), Math.sign(latitude * east), row.id);
      }
      assert.ok(Number(row.expected_scale) >= 0.9996 - 1e-15 && Number(row.expected_scale) < 1.0029, row.id);
    }
  }
  assert.ok(countOf(forced, ({ id }) => id.startsWith("limit-")) >= 100, "rows at the edge of the UTM grid");
  // 500 km from the central meridian the scale is about 0.9996 (1 + x² / 2R²).
  for (const row of rows.filter(({ id }) => id.startsWith("limit-"))) assert.ok(Number(row.expected_scale) > 1.0026, row.id);
});

test("local-frame.csv covers the poles, the date line, the heights and the distances", () => {
  const { header, rows } = readRows("test-vectors/local-frame.csv");
  assert.equal(
    header,
    "id,direction,origin_latitude,origin_longitude,origin_height,latitude,longitude,height,east,north,up," +
      "expected_east,expected_north,expected_up,expected_latitude,expected_longitude,expected_height,tolerance_metres",
  );
  uniqueIds(rows);
  assert.ok(rows.length >= 1500, `${rows.length} rows`);
  const forward = rows.filter(({ direction }) => direction === "forward");
  const inverse = rows.filter(({ direction }) => direction === "inverse");
  assert.equal(forward.length + inverse.length, rows.length);
  assert.ok(forward.length >= 700 && inverse.length >= 700, `${forward.length} forward, ${inverse.length} inverse`);
  assertDecimals(rows, ["expected_east", "expected_north", "expected_up", "expected_height"], 9);
  assertDecimals(rows, ["expected_latitude", "expected_longitude"], 14);
  for (const list of [forward, inverse]) {
    for (const [column, value] of [
      ["origin_latitude", "90"], ["origin_latitude", "-90"], ["origin_latitude", "0"],
      ["origin_longitude", "180"], ["origin_longitude", "-180"],
      ["origin_height", "-500"], ["origin_height", "100000"],
    ]) {
      assert.ok(countOf(list, (row) => row[column] === value) >= 10, `${column} ${value}`);
    }
    const distances = list.map((row) =>
      row.direction === "forward"
        ? Math.hypot(Number(row.expected_east), Number(row.expected_north), Number(row.expected_up))
        : Math.hypot(Number(row.east), Number(row.north), Number(row.up)));
    assert.ok(distances.every((distance) => distance <= 1000000), "farther than 1000 km");
    for (const [from, to] of [[0.5, 5], [5, 100], [100, 1e4], [1e4, 1e5], [1e5, 9e5], [9e5, 1e6]]) {
      assert.ok(distances.filter((distance) => distance >= from && distance <= to).length >= 30, `${from} to ${to} m`);
    }
  }
  assert.ok(rows.every((row) => row.tolerance_metres === "1e-8"));
  // Straight up from the origin is up, whatever the origin.
  for (const row of forward.filter(({ id }) => id.includes("-vertical-"))) {
    assert.ok(Math.hypot(Number(row.expected_east), Number(row.expected_north)) < 5e-9, row.id);
    assert.ok(Math.abs(Number(row.expected_up) - (Number(row.height) - Number(row.origin_height))) < 5e-9, row.id);
  }
});
