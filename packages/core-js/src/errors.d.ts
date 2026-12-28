// Types of errors.js. Written by hand; test/types.test.mjs compares every .d.ts
// file of the package with what the code really exports and returns.

/** Stable error codes, the same in the Java core. Branch on these. */
export type ErrorCode =
  | "INVALID_ARGUMENT"
  | "INVALID_NUMBER"
  | "INPUT_LIMIT_EXCEEDED"
  | "DIVISION_BY_ZERO"
  | "UNKNOWN_UNIT_CATEGORY"
  | "UNKNOWN_UNIT"
  | "INVALID_PRECISION"
  | "LATITUDE_OUT_OF_RANGE"
  | "LONGITUDE_OUT_OF_RANGE"
  | "INVALID_ANGLE"
  | "INVALID_ZONE"
  | "INVALID_HEMISPHERE"
  | "AMBIGUOUS_HEMISPHERE"
  | "INVALID_BAND"
  | "OUTSIDE_UTM_DOMAIN"
  | "OUTSIDE_UPS_DOMAIN"
  | "GRID_COORDINATE_OUT_OF_RANGE"
  | "INVALID_UTM"
  | "INVALID_MGRS"
  | "MGRS_SQUARE_NOT_IN_BAND"
  | "OUTSIDE_MGRS_DOMAIN"
  | "INVALID_GARS"
  | "INVALID_GEOREF"
  | "UNSUPPORTED_CRS"
  | "OUTSIDE_CRS_DOMAIN"
  | "NO_CONVERGENCE";

/** Every {@link ErrorCode}. */
export const ERROR_CODES: readonly ErrorCode[];

/**
 * The only error type the library throws for invalid input or an impossible
 * calculation. Branch on `code`; `message` is English developer text and may
 * change between versions.
 */
export class ConvertToolsError extends Error {
  constructor(code: ErrorCode, message: string);
  name: "ConvertToolsError";
  code: ErrorCode;
}
