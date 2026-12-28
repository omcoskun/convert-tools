// UTM, UPS and ECEF against PROJ. The other files for WGS 84 come from
// GeographicLib, whose method the cores follow; PROJ is a second opinion.
// Java runs the same rows (ReferenceVectorTest.java).

import assert from "node:assert/strict";
import test from "node:test";
import { transformPoint } from "@omcoskun/convert-tools";
import { MaxError, readVectors } from "./support/vectors.mjs";

const METRES_PER_DEGREE = (6378137 * Math.PI) / 180;

test("UTM, UPS and ECEF of WGS 84 match PROJ in both directions", (t) => {
  const rows = readVectors("wgs84-proj.csv");
  assert.equal(rows.length, 800);
  const failures = [];
  const forward = new MaxError("PROJ, forward", "m");
  const inverse = new MaxError("PROJ, inverse", "m");
  for (const row of rows) {
    const [latitude, longitude, x, y, z] = ["latitude", "longitude", "x", "y", "z"].map((name) => Number(row[name]));
    const geocentric = row.crs === "EPSG:4978";
    const height = geocentric ? Number(row.height) : 0;
    const geographic = geocentric
      ? { crs: "EPSG:4979", latitude, longitude, height }
      : { crs: "EPSG:4326", latitude, longitude };

    const there = transformPoint(geographic, row.crs);
    const away = geocentric
      ? Math.hypot(there.x - x, there.y - y, there.z - z)
      : Math.hypot(there.easting - x, there.northing - y);

    const projected = geocentric ? { crs: row.crs, x, y, z } : { crs: row.crs, easting: x, northing: y };
    const back = transformPoint(projected, geographic.crs);
    const off = Math.hypot(
      (back.latitude - latitude) * METRES_PER_DEGREE,
      (back.longitude - longitude) * METRES_PER_DEGREE * Math.cos((latitude * Math.PI) / 180),
      (back.height ?? 0) - height,
    );

    forward.add(away, row.id);
    inverse.add(off, row.id);
    const tolerance = Number(row.tolerance_metres);
    if (!(away <= tolerance)) failures.push(`${row.id}: forward off by ${away} m`);
    if (!(off <= tolerance)) failures.push(`${row.id}: inverse off by ${off} m`);
  }
  forward.report(t);
  inverse.report(t);
  assert.equal(failures.length, 0, `${failures.length} failures:\n${failures.slice(0, 15).join("\n")}`);
});
