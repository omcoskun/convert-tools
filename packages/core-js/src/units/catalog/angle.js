import { linearUnit, unitCategory } from "../unit-definition.js";

// The base unit is the degree. The radian is missing on purpose: 180/π is
// irrational, and every factor of this module is exact.
export const ANGLE = unitCategory(
  "angle",
  "Açı",
  "degree",
  "nato-mil",
  [
    linearUnit("degree", "Derece", "°", "1", "Tam turun 1/360'ı"),
    linearUnit("arcminute", "Yay dakikası", "′", ["1", "60"], "Derecenin 1/60'ı"),
    linearUnit("arcsecond", "Yay saniyesi", "″", ["1", "3600"], "Derecenin 1/3600'ü"),
    linearUnit("nato-mil", "NATO milyemi", "mil", ["9", "160"], "Tam turun 1/6400'ü"),
    linearUnit("gon", "Gon (grad)", "gon", ["9", "10"], "Tam turun 1/400'ü"),
    linearUnit("turn", "Tam tur", "tr", "360"),
  ],
);
