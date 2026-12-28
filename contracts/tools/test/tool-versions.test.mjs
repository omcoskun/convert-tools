import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";

import { printToolVersions, requireToolVersions } from "../lib/tool-versions.mjs";

const directory = mkdtempSync(path.join(tmpdir(), "tool-versions-"));
after(() => rmSync(directory, { recursive: true }));

/** A program that prints `text` to one of the outputs and ends with `status`. */
function fakeTool(name, text, { output = 1, status = 0 } = {}) {
  const file = path.join(directory, name);
  writeFileSync(file, `#!/bin/sh\nprintf '%s\\n' '${text}' >&${output}\nexit ${status}\n`);
  chmodSync(file, 0o755);
  return file;
}

/** Runs `call` and returns its result and what it printed. */
function captured(t, call) {
  const log = t.mock.method(console, "log", () => {});
  const result = call();
  log.mock.restore();
  return { result, printed: log.mock.calls.map(({ arguments: [line] }) => line) };
}

const geoConvert = fakeTool("GeoConvert", "GeoConvert: GeographicLib version 2.7");
// cs2cs has no --version: it prints its release and then refuses the option.
const cs2cs = fakeTool("cs2cs", "Rel. 9.9.0, September 15th, 2026\n<cs2cs>: \ninvalid option: --", { output: 2, status: 1 });

test("the versions the vectors were made with pass and are printed", (t) => {
  const { result, printed } = captured(t, () => requireToolVersions([geoConvert, cs2cs]));
  assert.deepEqual(result, {
    GeoConvert: "GeoConvert: GeographicLib version 2.7",
    cs2cs: "Rel. 9.9.0, September 15th, 2026",
  });
  assert.deepEqual(printed, ["GeoConvert: GeographicLib 2.7", "cs2cs: PROJ 9.9.0"]);
});

test("another version stops a generator, and is only printed where it is allowed", (t) => {
  const others = [
    [fakeTool("GeodSolve", "GeodSolve: GeographicLib version 2.8"), /GeodSolve: GeographicLib 2\.8, expected 2\.7/],
    [fakeTool("CartConvert", "CartConvert: GeographicLib version 2.7.1"), /CartConvert: GeographicLib 2\.7\.1, expected 2\.7/],
    [fakeTool("cct", "cct: Rel. 9.9.1, November 1st, 2026"), /cct: PROJ 9\.9\.1, expected 9\.9\.0/],
    [fakeTool("ConicProj", "something else"), /ConicProj: unknown version/],
  ];
  for (const [tool, message] of others) {
    captured(t, () => assert.throws(() => requireToolVersions([geoConvert, tool]), message));
  }
  const { printed } = captured(t, () => printToolVersions(others.map(([tool]) => tool)));
  assert.deepEqual(printed, [
    "GeodSolve: GeographicLib 2.8 (the vectors were made with 2.7)",
    "CartConvert: GeographicLib 2.7.1 (the vectors were made with 2.7)",
    "cct: PROJ 9.9.1 (the vectors were made with 9.9.0)",
    "ConicProj: unknown version",
  ]);
});

test("a tool that is not there is an error", () => {
  assert.throws(() => printToolVersions([path.join(directory, "missing")]), /missing: .*ENOENT/);
});
