// THIRD_PARTY_NOTICES.md is kept three times: at the root of the repository,
// in the npm package and in the jar. The copies must be the same bytes, name
// every source file that carries a third-party copyright, and hold the licence
// text word for word.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const NOTICES = "THIRD_PARTY_NOTICES.md";
const COPIES = [
  `packages/core-js/${NOTICES}`,
  `packages/core-java/src/main/resources/META-INF/${NOTICES}`,
];
const SOURCES = [
  { directory: "packages/core-js/src", extension: ".js" },
  { directory: "packages/core-java/src/main/java", extension: ".java" },
];

const read = (file) => readFileSync(path.join(ROOT, file), "utf8");
const notices = () => read(NOTICES);

function sourceFiles() {
  return SOURCES.flatMap(({ directory, extension }) =>
    readdirSync(path.join(ROOT, directory), { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(extension))
      .map((name) => `${directory}/${name.split(path.sep).join("/")}`),
  );
}

/** The names of source files the notices give, as paths from the root. */
function namedFiles() {
  return [...notices().matchAll(/`(packages\/[^`\s]+\.(?:js|java))`/g)].map((match) => match[1]);
}

test("the copies in the npm package and in the jar equal the root file", () => {
  const root = readFileSync(path.join(ROOT, NOTICES));
  for (const copy of COPIES) {
    assert.ok(root.equals(readFileSync(path.join(ROOT, copy))), `${copy} differs: cp ${NOTICES} ${copy}`);
  }
});

test("the npm package ships the notices", () => {
  // Maven puts src/main/resources into the jar by itself; npm needs the name.
  assert.ok(JSON.parse(read("packages/core-js/package.json")).files.includes(NOTICES));
});

test("the MIT licence text is there word for word", () => {
  // The same licence stands in the header of the ported files, wrapped
  // differently and behind comment marks.
  const words = (text) => text.replace(/^[ \t]*(?:\*|\/\/)?[ \t]?/gm, "").replace(/\s+/g, " ");
  const licence = (text) => /Permission is hereby granted.*?DEALINGS IN THE SOFTWARE\./.exec(words(text))?.[0];
  const expected = licence(read("packages/core-js/src/geodesy/measurement/geodesic-series.js"));
  assert.ok(expected?.length > 900);
  assert.equal(licence(notices()), expected);
  assert.match(notices(), /^Copyright \(c\) 2008-2025, Charles Karney$/m);
});

test("every source file with a third-party copyright or a port is named", () => {
  const ported = sourceFiles().filter((file) => {
    const text = read(file);
    return /Copyright \(c\)/.test(text) || /\bport(?:ed)? (?:of|from)\s+(?:\*\s+)?GeographicLib/i.test(text.replace(/\n\s*(?:\*|\/\/)?\s*/g, " "));
  });
  assert.ok(ported.length >= 12, `only ${ported.length} ported files found`);
  const named = new Set(namedFiles());
  assert.deepEqual(ported.filter((file) => !named.has(file)), []);
});

test("every source file the notices name exists", () => {
  const named = namedFiles();
  assert.ok(named.length > 0);
  assert.deepEqual(named.filter((file) => !existsSync(path.join(ROOT, file))), []);
});
