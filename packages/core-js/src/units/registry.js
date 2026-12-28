import { ConvertToolsError } from "../errors.js";
import { ANGLE, LENGTH } from "./catalog/index.js";

export const UNIT_CATEGORIES = Object.freeze([LENGTH, ANGLE]);

const CATEGORIES_BY_ID = new Map(
  UNIT_CATEGORIES.map((category) => [category.id, category]),
);

/**
 * @param {string} categoryId "length" or "angle"
 * @returns {import("../types.js").UnitCategory | undefined} undefined for an
 *   unknown id; never throws
 */
export function getCategory(categoryId) {
  return CATEGORIES_BY_ID.get(categoryId);
}

/**
 * @param {import("../types.js").UnitCategory | null | undefined} category the
 *   object from {@link getCategory}, not its id
 * @param {string} unitId
 * @returns {import("../types.js").UnitDefinition | undefined} undefined for an
 *   unknown id or without a category
 * @throws {import("../errors.js").ConvertToolsError} INVALID_ARGUMENT when
 *   `category` is something else, such as the id
 */
export function getUnit(category, unitId) {
  if (category == null) return undefined;
  if (!Array.isArray(category.units)) {
    throw new ConvertToolsError("INVALID_ARGUMENT", "category must be the object that getCategory returns.");
  }
  return category.units.find((unit) => unit.id === unitId);
}
