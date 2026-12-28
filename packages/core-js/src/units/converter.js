import {
  addRational,
  divideRational,
  exactFractionDigits,
  formatRational,
  multiplyRational,
  rationalToJson,
  subtractRational,
  toRational,
} from "../exact/rational.js";
import { getCategory, getUnit } from "./registry.js";
import { ConvertToolsError } from "../errors.js";

const ROUNDING_MODE = "HALF_UP";

// A symbol and an object without prototype cannot be written into a text.
function textOf(value) {
  try {
    return `${value}`;
  } catch {
    return `a value of type ${typeof value}`;
  }
}

function categoryOf(categoryId) {
  const category = getCategory(categoryId);
  if (!category) {
    throw new ConvertToolsError("UNKNOWN_UNIT_CATEGORY", `Unknown unit category: ${textOf(categoryId)}.`);
  }
  return category;
}

/**
 * Exact conversion between two units of one category. The result holds BigInt
 * values (`rational`, and `scale` and `offset` of the units), which
 * JSON.stringify refuses: store `exactValue`, which is JSON-safe.
 * @param {import("../types.js").RationalInput} input
 * @param {import("../types.js").UnitCategoryId} categoryId
 * @param {import("../types.js").UnitId} fromId
 * @param {import("../types.js").UnitId} toId
 * @param {number} [precision=24] fraction digits of the display `value`
 * @returns {import("../types.js").UnitConversion}
 * @throws {import("../errors.js").ConvertToolsError} UNKNOWN_UNIT_CATEGORY,
 *   UNKNOWN_UNIT, INVALID_NUMBER, INPUT_LIMIT_EXCEEDED, INVALID_PRECISION
 */
export function convertUnits(
  input,
  categoryId,
  fromId,
  toId,
  precision = 24,
) {
  const category = categoryOf(categoryId);
  const from = getUnit(category, fromId);
  const to = getUnit(category, toId);
  if (!from || !to) {
    throw new ConvertToolsError("UNKNOWN_UNIT", `Unknown unit in category ${categoryId}.`);
  }

  const source = toRational(input);
  const base = addRational(
    multiplyRational(source, from.scale),
    from.offset,
  );
  const result = divideRational(
    subtractRational(base, to.offset),
    to.scale,
  );
  const factor = divideRational(from.scale, to.scale);
  const requiredFractionDigits = exactFractionDigits(result);
  const value = formatRational(result, precision);
  const formattedFactor = formatRational(factor, precision);
  const exactDecimal =
    requiredFractionDigits !== null &&
    requiredFractionDigits <= precision;

  return {
    rational: result,
    value,
    exactValue: rationalToJson(result),
    exactMetres: categoryId === "length" ? rationalToJson(base) : null,
    exactFactor: rationalToJson(factor),
    exactDecimal,
    rounded: !exactDecimal,
    terminatingDecimal: requiredFractionDigits !== null,
    requiredFractionDigits,
    precision,
    roundingMode: ROUNDING_MODE,
    factor: formattedFactor,
    from,
    to,
  };
}

/**
 * Exact length conversion, e.g. `convertLength("1", "nautical-mile", "metre")`.
 * @param {import("../types.js").RationalInput} input
 * @param {import("../types.js").LengthUnitId} fromId
 * @param {import("../types.js").LengthUnitId} toId
 * @param {number} [precision=24] fraction digits of the display `value`
 * @returns {import("../types.js").UnitConversion}
 * @throws {import("../errors.js").ConvertToolsError} UNKNOWN_UNIT,
 *   INVALID_NUMBER, INPUT_LIMIT_EXCEEDED, INVALID_PRECISION
 */
export function convertLength(input, fromId, toId, precision = 24) {
  return convertUnits(input, "length", fromId, toId, precision);
}

/**
 * Converts `input` to every other unit of the category. Each entry has the
 * fields of {@link convertUnits} and those of its target unit (`id`, `label`,
 * `symbol`, `scale`, `offset`, `detail`).
 * @param {import("../types.js").RationalInput} input
 * @param {import("../types.js").UnitCategoryId} categoryId
 * @param {import("../types.js").UnitId} fromId
 * @param {number} [precision=18] fraction digits of the display `value`
 * @returns {import("../types.js").UnitConversionEntry[]}
 * @throws {import("../errors.js").ConvertToolsError} UNKNOWN_UNIT_CATEGORY,
 *   UNKNOWN_UNIT, INVALID_NUMBER, INPUT_LIMIT_EXCEEDED, INVALID_PRECISION
 */
export function convertToAll(input, categoryId, fromId, precision = 18) {
  const category = categoryOf(categoryId);
  return category.units
    .filter((unit) => unit.id !== fromId)
    .map((unit) => ({
      ...unit,
      ...convertUnits(input, categoryId, fromId, unit.id, precision),
    }));
}
