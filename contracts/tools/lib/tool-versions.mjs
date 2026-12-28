// The versions of the reference tools. Another version of GeographicLib or PROJ
// can give other digits, so the generators run only with the versions that made
// the vector files; the validators just say what they used.

import { spawnSync } from "node:child_process";
import path from "node:path";

const LIBRARIES = [
  { library: "GeographicLib", expected: "2.7", pattern: /GeographicLib version (\S+)/ },
  { library: "PROJ", expected: "9.9.0", pattern: /\bRel\. (\d+\.\d+\.\d+)/ },
];

function readVersion(command) {
  const name = path.basename(command);
  // cs2cs takes no --version, but prints its release before it says so.
  const { error, stdout, stderr } = spawnSync(command, ["--version"], { encoding: "utf8" });
  if (error) throw new Error(`${name}: ${error.message}`);
  for (const line of `${stdout}\n${stderr}`.split("\n")) {
    for (const { library, expected, pattern } of LIBRARIES) {
      const version = pattern.exec(line)?.[1];
      if (version) return { name, line: line.trim(), label: `${name}: ${library} ${version}`, expected, known: version === expected };
    }
  }
  return { name, line: "", label: `${name}: unknown version`, known: false };
}

function print(versions) {
  for (const { label, expected, known } of versions) {
    console.log(known || !expected ? label : `${label} (the vectors were made with ${expected})`);
  }
  return Object.fromEntries(versions.map(({ name, line }) => [name, line]));
}

/** Prints the version of each tool; returns the line each one printed, by name. */
export function printToolVersions(commands) {
  return print(commands.map(readVersion));
}

/** The same for a generator: throws unless every tool has the expected version. */
export function requireToolVersions(commands) {
  const versions = commands.map(readVersion);
  const other = versions.filter(({ known }) => !known);
  if (other.length > 0) {
    throw new Error(other.map(({ label, expected }) => (expected ? `${label}, expected ${expected}` : label)).join("\n"));
  }
  return print(versions);
}
