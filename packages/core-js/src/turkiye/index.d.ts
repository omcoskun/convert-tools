// Types of the entry point "/turkiye". Written by hand; test/types.test.mjs
// compares them with the functions.

import type { CrsDefinition, TurkiyeCrsCode, TurkiyePointInput, TurkiyePointOf } from "../types.js";

export * from "../types.js";
export { ConvertToolsError, ERROR_CODES } from "../errors.js";
export type { ErrorCode } from "../errors.js";

/** Every code of {@link getTurkiyeCrs} and {@link transformTurkiyePoint}. */
export const TURKIYE_CRS_CODES: readonly TurkiyeCrsCode[];

/**
 * Name, axes, unit, datum and area of use of a CRS from the EPSG dataset. `axes`
 * shows EPSG's order: northing before easting in the 3-degree zones.
 */
export function getTurkiyeCrs(value: string | number): CrsDefinition<TurkiyeCrsCode>;

/**
 * Transforms a position in Türkiye within TUREF, within ED50, or between TUREF
 * and WGS 84. The last is EPSG:5261, accurate to 1 m, and the result says so.
 * ED50 with another datum is refused, and so is a position outside Türkiye.
 * @example
 * transformTurkiyePoint({ crs: "EPSG:4326", latitude: 39.9, longitude: 32.8 }, "EPSG:5254")
 */
export function transformTurkiyePoint<S extends string | number, T extends string | number>(
  point: TurkiyePointInput<S>,
  targetCrs: T,
): TurkiyePointOf<T>;
