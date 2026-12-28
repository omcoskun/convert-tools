// Types of the entry point "/geodesy". Written by hand; test/types.test.mjs
// compares them with the functions. Every function throws ConvertToolsError
// with one of the ErrorCode values; the sources say which.

import type {
  Axis,
  CartesianInput,
  CoordinateInput,
  CoordinateResults,
  CrsCode,
  CrsDefinition,
  CrsPointInput,
  CrsPointOf,
  CrsTransformResult,
  DirectGeodesicResult,
  EcefCoordinate,
  GarsCell,
  GarsSource,
  GeodesicOptions,
  GeodesicPath,
  GeodesicPathOptions,
  GeodesicResult,
  GeodeticCoordinate,
  GeoPoint,
  GeoPointWithHeight,
  GeodeticPoint,
  GeorefCell,
  GeorefSource,
  GridCoordinate,
  GridFactors,
  GridFactorsOptions,
  GridPointSource,
  LocalFrame,
  MgrsCell,
  MgrsSource,
  NumberInput,
  NumericGeoPoint,
  PointSource,
  PolylineMeasurement,
  TransformCrsCode,
  TriaxialCoordinate,
  TriaxialDirectResult,
  TriaxialInverseResult,
  TriaxialOptions,
  TriaxialPoint,
  UtmInverseOptions,
  Wgs84Ellipsoid,
  Wgs84Point,
} from "../types.js";

export * from "../types.js";
export { ConvertToolsError, ERROR_CODES } from "../errors.js";
export type { ErrorCode } from "../errors.js";

/** The WGS 84 constants; frozen. */
export const WGS84: Wgs84Ellipsoid;

// ----------------------------------------------------------- Read a point

/** @example fromDecimalDegrees("39,933365", 32.859742) */
export function fromDecimalDegrees(latitude: NumberInput, longitude: NumberInput): PointSource;

/**
 * Parses degree-minute-second text. A unit mark decides what its number is;
 * numbers without marks are degrees, minutes, seconds in that order.
 * @example fromDms(`39°56'00.114"N`, `32°51'35.071"E`)
 */
export function fromDms(latitude: NumberInput, longitude: NumberInput): PointSource;

/** Parses degree-decimal-minute text; same rules as {@link fromDms}. */
export function fromDdm(latitude: NumberInput, longitude: NumberInput): PointSource;

/**
 * Parses NMEA 0183 position fields.
 * @example fromNmea("3956.0019N", "03251.5845E")
 */
export function fromNmea(latitude: string, longitude: string): PointSource;

/** Decodes MGRS to the centre of its square. */
export function fromMgrs(value: string): MgrsSource;

/** Decodes GARS to the centre of its cell. */
export function fromGars(value: string): GarsSource;

/** Decodes GEOREF to the centre of its cell. */
export function fromGeoref(value: string): GeorefSource;

/**
 * UTM or UPS coordinates with a hemisphere. Write it as a word: the letter S is
 * also latitude band S, and is refused where the numbers fit both. "36S 500000
 * 4420370" copied from a map of Turkey goes to {@link fromUtmBand}.
 * @param zone 0 (UPS) … 60
 * @param hemisphere "north" or "south"; "N" and "S" for short
 * @param easting metres; "500,000" is refused as ambiguous
 * @param northing metres
 */
export function fromUtmUps(
  zone: NumberInput,
  hemisphere: string,
  easting: NumberInput,
  northing: NumberInput,
): GridPointSource;

/**
 * UTM or UPS coordinates in one text: "36N 304024 4085894", "21south 400357
 * 4257699", "UPS N 2000000 1500000", or what `coordinateResults` writes in
 * `utmUps`. A latitude band letter is read too ("35T 666000 4540000"), except
 * where it can also be a hemisphere: "36S 304024 4085894" is refused.
 */
export function fromUtmText(value: string): GridPointSource;

/**
 * UTM coordinates with a latitude band letter, as printed on maps and by GPS
 * receivers. The point must lie in the band.
 * @param zone 1 … 60
 * @param band C … X without I and O
 * @param easting metres
 * @param northing metres
 */
export function fromUtmBand(
  zone: NumberInput,
  band: string,
  easting: NumberInput,
  northing: NumberInput,
): GridPointSource;

// ---------------------------------------------------------- Write a point

/**
 * One point in every supported notation, with the resolution of each.
 * @param mgrsPrecision 0 … 5, default 5; the text "0" … "5" is accepted too
 */
export function coordinateResults(point: CoordinateInput, mgrsPrecision?: NumberInput): CoordinateResults;

/** @param secondDigits 0 … 9, default 5 */
export function formatDms(value: number, axis: Axis, secondDigits?: number): string;

/** @param minuteDigits 0 … 9, default 7 */
export function formatDdm(value: number, axis: Axis, minuteDigits?: number): string;

/**
 * NMEA 0183 text such as "3956.0019N".
 * @param minuteDigits 0 … 9, default 4
 */
export function formatNmea(value: number, axis: Axis, minuteDigits?: number): string;

/** Parses one NMEA 0183 field to degrees, negative for S or W. */
export function parseNmea(text: string, axis: Axis): number;

// ------------------------------------------------------------------ Grids

/**
 * Encodes a point as MGRS; the digits are truncated. A point from fromUtmUps,
 * fromUtmBand, fromMgrs or decodeMgrs keeps the digits it was entered with,
 * exactly as in {@link coordinateResults}.
 * @param precision digits per axis: 0 (100 km) … 5 (1 m), default 5
 */
export function encodeMgrs(point: CoordinateInput, precision?: number): string;
/** Latitude first. The form with one object cannot be called in the wrong order. */
export function encodeMgrs(latitude: number, longitude: number, precision?: number): string;

/**
 * Encodes UTM or UPS coordinates as MGRS without a detour through latitude and
 * longitude.
 * @param zone 0 for UPS, otherwise 1–60
 * @param north hemisphere of the false northing
 * @param precision digits per axis: 0 (100 km) … 5 (1 m), default 5
 */
export function encodeMgrsFromUtmUps(
  zone: number,
  north: boolean,
  easting: NumberInput,
  northing: NumberInput,
  precision?: number,
): string;

/**
 * Decodes MGRS to its grid square.
 * @param center true (default): the centre of the square; false: its
 *   south-west corner
 */
export function decodeMgrs(value: string, center?: boolean): MgrsCell;

/** Encodes a point as a 5-minute GARS cell. */
export function encodeGars(point: Wgs84Point): string;
/** Longitude first. The form with one object cannot be called in the wrong order. */
export function encodeGars(longitude: NumberInput, latitude: NumberInput): string;

export function decodeGars(value: string): GarsCell;

/**
 * Encodes a point as GEOREF; the digits are truncated.
 * @param precision digits per axis, 0 … 5, default 4
 */
export function encodeGeoref(point: Wgs84Point, precision?: number): string;
/** Longitude first. The form with one object cannot be called in the wrong order. */
export function encodeGeoref(longitude: NumberInput, latitude: NumberInput, precision?: number): string;

export function decodeGeoref(value: string): GeorefCell;

// ------------------------------------------------------------ Projections

/**
 * Projects a point to UTM, or to UPS (zone 0) where UTM does not apply. Only
 * latitude and longitude are used, not the `sourceGrid` of a point.
 */
export function utmUpsForward(point: Wgs84Point): GridCoordinate;
/** Latitude first. The form with one object cannot be called in the wrong order. */
export function utmUpsForward(latitude: number, longitude: number): GridCoordinate;

/**
 * Inverse of {@link utmUpsForward}.
 * @param zone 0 for UPS, otherwise 1–60
 * @param north true or false; a letter is refused
 */
export function utmUpsInverse(
  zone: number,
  north: boolean,
  easting: NumberInput,
  northing: NumberInput,
  options?: UtmInverseOptions,
): NumericGeoPoint;

/**
 * Meridian convergence and point scale of UTM, or of UPS (zone 0) where UTM
 * does not apply: grid bearing = true bearing - convergenceDegrees.
 * @param options `{ zone }`: 1–60, or 0 for UPS; default the standard zone
 */
export function gridFactors(point: Wgs84Point, options?: GridFactorsOptions): GridFactors;

/** Geodetic to ECEF coordinates in metres; without `height` it is 0. */
export function geodeticToEcef(point: GeoPointWithHeight): EcefCoordinate;
/** Latitude first. The form with one object cannot be called in the wrong order. */
export function geodeticToEcef(
  latitude: NumberInput,
  longitude: NumberInput,
  height?: NumberInput,
): EcefCoordinate;

/** ECEF coordinates in metres to latitude, longitude and ellipsoidal height. */
export function ecefToGeodetic(x: NumberInput, y: NumberInput, z: NumberInput): GeodeticCoordinate;

/**
 * Metres to the east, north and up (or north, east and down) of an origin. The
 * result is frozen; its functions convert positions both ways.
 * @example
 * createLocalFrame({ latitude: 39.9, longitude: 32.8, height: 900 }).toEnu({ latitude: 40, longitude: 33, height: 1000 })
 */
export function createLocalFrame(origin: GeodeticPoint): LocalFrame;

/**
 * Transforms a position between two supported CRSs. The coordinates have
 * names, so their order cannot be mistaken; exactly those of the CRS must be
 * there, and `zone` and `north` of a result of {@link utmUpsForward} must be
 * those of the CRS. From 3D to 2D the height is dropped; from 2D to 3D is
 * refused.
 * @example
 * transformPoint({ crs: "EPSG:4326", latitude: 39.9, longitude: 32.8 }, "EPSG:32636")
 */
export function transformPoint<S extends string | number, T extends string | number>(
  point: CrsPointInput<S>,
  targetCrs: T,
): CrsPointOf<T>;

/**
 * Transforms x/y between supported CRSs. Geographic input is x = longitude,
 * y = latitude. EPSG:4978 and EPSG:4979 need {@link transformPoint}.
 */
export function transformCrs(
  source: string | number,
  target: string | number,
  x: NumberInput,
  y: NumberInput,
): CrsTransformResult;

/** "EPSG:4326" from "EPSG:4326", "4326" or 4326; for the codes of transformCrs. */
export function normalizeEpsg(value: string | number): TransformCrsCode;

/** The codes of transformCrs for display; the UTM zones are written as ranges. */
export const SUPPORTED_CRS: readonly string[];

/** Every single code of {@link getCrs} and {@link transformPoint}. */
export const SUPPORTED_CRS_CODES: readonly CrsCode[];

/** Never throws, whatever it is given. */
export function isSupportedCrs(value: unknown): boolean;

/** Name, axes, unit, datum and area of use of a CRS from the EPSG dataset. */
export function getCrs(value: string | number): CrsDefinition;

// -------------------------------------------------------------- Geodesics

/**
 * Distance, azimuths and area between two points on an ellipsoid. Test
 * `azimuthDefined` before using the bearings: they are null for coincident
 * points.
 */
export function inverseGeodesic(start: GeoPoint, end: GeoPoint, options?: GeodesicOptions): GeodesicResult;

/**
 * End point after a distance along a bearing.
 * @param initialBearingDegrees clockwise from north
 * @param distanceMetres not negative
 */
export function directGeodesic(
  start: GeoPoint,
  initialBearingDegrees: NumberInput,
  distanceMetres: NumberInput,
  options?: GeodesicOptions,
): DirectGeodesicResult;

/** Sum of the ellipsoidal segment lengths of a polyline. */
export function measureGeodesicPolyline(
  points: readonly GeoPoint[],
  options?: GeodesicOptions,
): PolylineMeasurement;

/** The shortest geodesic with vertices for drawing. */
export function sampleGeodesicPath(
  start: GeoPoint,
  end: GeoPoint,
  options?: GeodesicPathOptions,
): GeodesicPath;

// ----------------------------------------------------- Triaxial ellipsoid

/** Cartesian position of an ellipsoidal (beta, omega); frozen. */
export function triaxialToCartesian(point: TriaxialPoint, options: TriaxialOptions): Readonly<EcefCoordinate>;

/**
 * Ellipsoidal (beta, omega) of a Cartesian position, moved onto the surface
 * along the line through the centre.
 */
export function cartesianToTriaxial(point: CartesianInput, options: TriaxialOptions): TriaxialCoordinate;

/** The shortest geodesic between two points of a triaxial ellipsoid. */
export function inverseTriaxialGeodesic(
  start: TriaxialPoint,
  end: TriaxialPoint,
  options: TriaxialOptions,
): TriaxialInverseResult;

/**
 * The end of a geodesic of a triaxial ellipsoid.
 * @param azimuthDegrees clockwise from the line of constant omega
 * @param distance not negative, in the unit of the semiaxes
 */
export function directTriaxialGeodesic(
  start: TriaxialPoint,
  azimuthDegrees: NumberInput,
  distance: NumberInput,
  options: TriaxialOptions,
): TriaxialDirectResult;
