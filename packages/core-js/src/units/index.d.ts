// Types of the entry points "/units" and "/length". Written by hand;
// test/types.test.mjs compares them with the functions.

import type {
  JsonRational,
  LengthUnitId,
  Rational,
  RationalInput,
  UnitCategory,
  UnitCategoryId,
  UnitConversion,
  UnitConversionEntry,
  UnitDefinition,
  UnitId,
} from "../types.js";

export * from "../types.js";
export { ConvertToolsError, ERROR_CODES } from "../errors.js";
export type { ErrorCode } from "../errors.js";

/** Every category with its units, for menus. */
export const UNIT_CATEGORIES: readonly UnitCategory[];

/**
 * Exact length conversion, e.g. `convertLength("1", "nautical-mile", "metre")`.
 * @param precision fraction digits of the display `value`, default 24
 */
export function convertLength(
  input: RationalInput,
  fromId: LengthUnitId,
  toId: LengthUnitId,
  precision?: number,
): UnitConversion<"length">;

/**
 * Exact conversion between two units of one category, "length" or "angle", e.g.
 * `convertUnits("45", "angle", "degree", "nato-mil")`.
 * @param precision fraction digits of the display `value`, default 24
 */
export function convertUnits<C extends UnitCategoryId>(
  input: RationalInput,
  categoryId: C,
  fromId: UnitId<C>,
  toId: UnitId<C>,
  precision?: number,
): UnitConversion<C>;

/**
 * Converts `input` to every other unit of the category.
 * @param precision fraction digits of the display `value`, default 18
 */
export function convertToAll<C extends UnitCategoryId>(
  input: RationalInput,
  categoryId: C,
  fromId: UnitId<C>,
  precision?: number,
): UnitConversionEntry<C>[];

/** The category, or undefined for an unknown id. */
export function getCategory<C extends UnitCategoryId>(categoryId: C): UnitCategory<C>;
export function getCategory(categoryId: string): UnitCategory | undefined;

/**
 * The unit, or undefined for an unknown id.
 * @param category the object from getCategory, not its id
 */
export function getUnit<C extends UnitCategoryId>(
  category: UnitCategory<C> | null | undefined,
  unitId: string,
): UnitDefinition<C> | undefined;

/**
 * Parses an exact decimal ("1852", "-0.25", "3e-4") or a safe integer. White
 * space inside the number is accepted only between groups of three digits.
 */
export function parseDecimal(input: string | number | bigint): Rational;

export function toRational(value: RationalInput): Rational;

export function rationalToJson(value: RationalInput): JsonRational;

/**
 * Decimal text rounded HALF_UP.
 * @param maximumFractionDigits default 24
 */
export function formatRational(value: RationalInput, maximumFractionDigits?: number): string;
