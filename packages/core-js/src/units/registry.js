import { ConvertToolsError } from "../errors.js";
import { LENGTH } from "./catalog/index.js";

export const UNIT_CATEGORIES = Object.freeze([LENGTH]);

const CATEGORIES_BY_ID = new Map(
  UNIT_CATEGORIES.map((category) => [category.id, category]),
);

/**
 * @param {string} categoryId e.g. "length"
 * @returns {import("../types.js").UnitCategory | undefined}
 */
export function getCategory(categoryId) {
  return CATEGORIES_BY_ID.get(categoryId);
}

/**
 * @param {import("../types.js").UnitCategory | undefined} category the object
 *   from {@link getCategory}, not its id
 * @param {string} unitId
 * @returns {import("../types.js").UnitDefinition | undefined}
 */
export function getUnit(category, unitId) {
  if (category == null) return undefined;
  if (!Array.isArray(category.units)) {
    throw new ConvertToolsError("INVALID_ARGUMENT", "category must be the object that getCategory returns.");
  }
  return category.units.find((unit) => unit.id === unitId);
}
