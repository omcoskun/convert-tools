// Shared types of the public API. Written by hand; there is no types.js. The
// JSDoc of the sources refers to these types as import("../types.js").Name.
// Results are described exactly. `readonly` means that the value is frozen;
// on an input it means that the function does not change it.

// ---------------------------------------------------------------- Numbers

/** A number, or a decimal text with a point or a comma ("39.93", "39,93"). */
export type NumberInput = number | string;

/** Exact rational number in lowest terms; `d` is always positive. */
export interface Rational {
  readonly n: bigint;
  readonly d: bigint;
}

/** JSON-safe rational: decimal integer strings. */
export interface JsonRational {
  readonly numerator: string;
  readonly denominator: string;
}

export type RationalComponent = string | number | bigint;

/**
 * Anything `toRational` accepts: a decimal string ("1852", "3e-4"), a safe
 * integer, a BigInt, a Rational, a JsonRational or a [numerator, denominator]
 * pair. A number with a fraction is refused: write it as text.
 */
export type RationalInput =
  | string
  | number
  | bigint
  | { readonly n: RationalComponent; readonly d: RationalComponent }
  | { readonly numerator: RationalComponent; readonly denominator: RationalComponent }
  | readonly [RationalComponent, RationalComponent];

// ------------------------------------------------------------------ Units

/** The unit ids of each category. */
export interface UnitIdsByCategory {
  length:
    | "millimetre"
    | "centimetre"
    | "metre"
    | "kilometre"
    | "inch"
    | "foot"
    | "yard"
    | "mile"
    | "nautical-mile"
    | "us-survey-foot"
    | "fathom"
    | "data-mile";
  /** No radian: 180/π is irrational, and every factor here is exact. */
  angle: "degree" | "arcminute" | "arcsecond" | "nato-mil" | "gon" | "turn";
}

export type UnitCategoryId = keyof UnitIdsByCategory;
export type UnitId<C extends UnitCategoryId = UnitCategoryId> = UnitIdsByCategory[C];
export type LengthUnitId = UnitId<"length">;
export type AngleUnitId = UnitId<"angle">;

export interface UnitDefinition<C extends UnitCategoryId = UnitCategoryId> {
  /** Stable identifier, e.g. "nautical-mile". */
  readonly id: UnitId<C>;
  /** Display name (Turkish in the built-in catalogue). */
  readonly label: string;
  /** E.g. "NM". */
  readonly symbol: string;
  /** Size in the base unit of the category: metres, or degrees for an angle. */
  readonly scale: Rational;
  readonly offset: Rational;
  readonly detail?: string;
}

export interface UnitCategory<C extends UnitCategoryId = UnitCategoryId> {
  readonly id: C;
  readonly label: string;
  readonly defaultFrom: UnitId<C>;
  readonly defaultTo: UnitId<C>;
  readonly units: readonly UnitDefinition<C>[];
}

/**
 * Result of a unit conversion. It holds BigInt values (`rational`, and `scale`
 * and `offset` of the units), which JSON.stringify refuses; store `exactValue`.
 */
export interface UnitConversion<C extends UnitCategoryId = UnitCategoryId> {
  /** Exact result. */
  rational: Rational;
  /** Decimal text rounded HALF_UP to `precision` digits; for display only. */
  value: string;
  /** Exact result; use this when chaining. */
  exactValue: JsonRational;
  /** The input in metres; null outside the length category. */
  exactMetres: C extends "length" ? JsonRational : null;
  exactFactor: JsonRational;
  /** `value` is the exact result. */
  exactDecimal: boolean;
  rounded: boolean;
  terminatingDecimal: boolean;
  /** Digits the exact decimal needs; null when it never ends. */
  requiredFractionDigits: number | null;
  precision: number;
  roundingMode: "HALF_UP";
  factor: string;
  from: UnitDefinition<C>;
  to: UnitDefinition<C>;
}

/** One entry of `convertToAll`: the target unit's own fields and the result. */
export interface UnitConversionEntry<C extends UnitCategoryId = UnitCategoryId> extends UnitConversion<C> {
  id: UnitId<C>;
  label: string;
  symbol: string;
  scale: Rational;
  offset: Rational;
  detail?: string;
}

// ------------------------------------------------- Points and coordinates

export type Axis = "latitude" | "longitude";

/**
 * Point given by the caller; text is parsed as decimal degrees. The geodesic
 * functions take it on any ellipsoid and do not look at a `crs`.
 */
export interface GeoPoint {
  readonly latitude: NumberInput;
  readonly longitude: NumberInput;
}

/** {@link GeoPoint} for the functions that take WGS 84 only. */
export interface Wgs84Point extends GeoPoint {
  /** EPSG:4326 or EPSG:4979; anything else is refused with UNSUPPORTED_CRS. */
  readonly crs?: string | number | undefined;
}

/** {@link Wgs84Point} with an optional ellipsoidal height in metres. */
export interface GeoPointWithHeight extends Wgs84Point {
  readonly height?: NumberInput | undefined;
}

/** {@link Wgs84Point} with its height above the ellipsoid in metres. */
export interface GeodeticPoint extends Wgs84Point {
  readonly height: NumberInput;
}

export interface NumericGeoPoint {
  latitude: number;
  longitude: number;
}

/** UTM (zone 1–60) or UPS (zone 0) grid coordinate. */
export interface GridCoordinate {
  zone: number;
  north: boolean;
  /** Metres. */
  easting: number;
  /** Metres. */
  northing: number;
}

/** Options of gridFactors. A plain object; unknown keys are refused. */
export interface GridFactorsOptions {
  /** 1–60, or 0 for UPS; without it the standard zone of the point. */
  readonly zone?: number | undefined;
}

/** How a UTM or UPS grid lies at one point. */
export interface GridFactors {
  /** 1–60, or 0 for UPS. */
  zone: number;
  north: boolean;
  /**
   * Bearing of grid north, clockwise from true north: grid bearing = true
   * bearing - convergence. At a pole true north is that of the longitude given.
   */
  convergenceDegrees: number;
  /** Length in the grid / length on the ellipsoid, at the point. */
  scale: number;
}

/** Earth-Centred Earth-Fixed Cartesian coordinate on WGS 84, metres. */
export interface EcefCoordinate {
  x: number;
  y: number;
  z: number;
}

/** Geodetic coordinate on WGS 84. */
export interface GeodeticCoordinate {
  /** Degrees, -90 … 90. */
  latitude: number;
  /** Degrees, -180 … 180. */
  longitude: number;
  /** Ellipsoidal height in metres. */
  height: number;
}

/** East, north and up of the origin of a local frame, metres. */
export interface EnuCoordinate {
  east: number;
  north: number;
  up: number;
}

/** North, east and down of the origin of a local frame, metres. */
export interface NedCoordinate {
  north: number;
  east: number;
  down: number;
}

export interface EnuInput {
  readonly east: NumberInput;
  readonly north: NumberInput;
  readonly up: NumberInput;
  readonly down?: undefined;
}

export interface NedInput {
  readonly north: NumberInput;
  readonly east: NumberInput;
  readonly down: NumberInput;
  readonly up?: undefined;
}

/** ECEF coordinates on WGS 84 for a local frame, metres. */
export interface EcefInput extends CartesianInput {
  /** EPSG:4978; anything else is refused with UNSUPPORTED_CRS. */
  readonly crs?: string | number | undefined;
}

/**
 * Local Cartesian coordinates around an origin; see createLocalFrame. The
 * functions do not need the object: `points.map(frame.toEnu)` works.
 */
export interface LocalFrame {
  readonly origin: Readonly<GeodeticCoordinate>;
  readonly toEnu: (point: GeodeticPoint) => EnuCoordinate;
  readonly fromEnu: (position: EnuInput) => GeodeticCoordinate;
  readonly toNed: (point: GeodeticPoint) => NedCoordinate;
  readonly fromNed: (position: NedInput) => GeodeticCoordinate;
  readonly ecefToEnu: (position: EcefInput) => EnuCoordinate;
  readonly enuToEcef: (position: EnuInput) => EcefCoordinate;
  readonly ecefToNed: (position: EcefInput) => NedCoordinate;
  readonly nedToEcef: (position: NedInput) => EcefCoordinate;
}

/** Digits per axis of an MGRS or GEOREF code. */
export type GridPrecision = 0 | 1 | 2 | 3 | 4 | 5;

/** Decoded MGRS square. */
export interface MgrsCell extends NumericGeoPoint, GridCoordinate {
  precision: GridPrecision;
  cellMetres: number;
}

/** Decoded GARS or GEOREF cell; the point is the cell centre. */
export interface AngularCell extends NumericGeoPoint {
  precision: number;
  cellDegrees: number;
}

export interface GarsCell extends AngularCell {
  /** Characters of the code: 5 (30'), 6 (15') or 7 (5'). */
  precision: 5 | 6 | 7;
}

export interface GeorefCell extends AngularCell {
  precision: GridPrecision;
}

export type SourceKind = "point" | "cell" | "area";

/** Point produced by a `from*` parser, with what the input could resolve. */
export interface CoordinateSource extends NumericGeoPoint {
  sourceKind: SourceKind;
  sourceCellMetres?: number | undefined;
  sourceCellDegrees?: number | undefined;
  /**
   * The UTM/UPS coordinates the point was entered with, or the centre of the
   * MGRS square it was decoded from.
   */
  sourceGrid?: GridCoordinate | undefined;
}

/** Result of fromDecimalDegrees, fromDms, fromDdm and fromNmea. */
export interface PointSource extends CoordinateSource {
  sourceKind: "point";
  sourceCellMetres?: undefined;
  sourceCellDegrees?: undefined;
  sourceGrid?: undefined;
}

/** Result of fromUtmUps and fromUtmBand. */
export interface GridPointSource extends CoordinateSource {
  sourceKind: "point";
  sourceCellMetres?: undefined;
  sourceCellDegrees?: undefined;
  sourceGrid: GridCoordinate;
}

/** Result of fromMgrs. */
export interface MgrsSource extends CoordinateSource {
  sourceKind: "cell";
  sourceCellMetres: number;
  sourceCellDegrees?: undefined;
  sourceGrid: GridCoordinate;
}

/** Result of fromGars. */
export interface GarsSource extends CoordinateSource {
  sourceKind: "area";
  sourceCellMetres?: undefined;
  sourceCellDegrees: number;
  sourceGrid?: undefined;
}

/** Result of fromGeoref. */
export interface GeorefSource extends CoordinateSource {
  sourceKind: "cell";
  sourceCellMetres?: undefined;
  sourceCellDegrees: number;
  sourceGrid?: undefined;
}

/**
 * What coordinateResults and encodeMgrs take: a {@link CoordinateSource}, an
 * {@link MgrsCell}, or just latitude and longitude.
 */
export interface CoordinateInput extends Wgs84Point {
  readonly sourceKind?: SourceKind | undefined;
  readonly sourceCellMetres?: number | undefined;
  readonly sourceCellDegrees?: number | undefined;
  readonly sourceGrid?: Readonly<GridCoordinate> | undefined;
}

export interface AngularRounding {
  kind: "angular-rounding";
  stepDegrees: number;
  maximumErrorDegrees: number;
}

export interface GridRounding {
  kind: "grid-rounding";
  stepMetres: number;
  maximumErrorMetresPerAxis: number;
}

export interface GridCellResolution {
  kind: "grid-cell";
  cellMetres: number;
  decodedPoint: "cell-center";
  maximumCenterOffsetMetres: number;
}

export interface AngularCellResolution {
  kind: "angular-cell";
  cellDegrees: number;
  decodedPoint: "cell-center";
  maximumCenterOffsetDegreesPerAxis: number;
}

/** One point in every supported notation. */
export interface CoordinateResults extends NumericGeoPoint {
  /** Decimal degrees, latitude first: "39.9333650000, 32.8597420000". */
  dd: string;
  dms: string;
  ddm: string;
  /** With spaces between the parts: "36 S VK 88015 20370". */
  mgrs: string;
  /** "36N  488015.988 E  4420370.844 N", "21south  …", or "UPS N  …" near the poles. */
  utmUps: string;
  gars: string;
  georef: string;
  resolution: {
    dd: AngularRounding;
    dms: AngularRounding;
    ddm: AngularRounding;
    mgrs: GridCellResolution;
    utmUps: GridRounding;
    gars: AngularCellResolution;
    georef: AngularCellResolution;
  };
  sourceKind: SourceKind;
  sourceCellMetres: number | undefined;
  sourceCellDegrees: number | undefined;
  /** The MGRS square written is smaller than the cell the point stands for. */
  mgrsFinerThanSource: boolean;
}

export interface UtmInverseOptions {
  /**
   * false skips the 80°S…84°N check on the result, for MGRS squares that reach
   * beyond the UTM latitude bands. Default true.
   */
  readonly latitudeLimit?: boolean | undefined;
}

// ------------------------------------------- Coordinate reference systems

type Digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9";
type UtmZoneDigits = `0${Exclude<Digit, "0">}` | `${"1" | "2" | "3" | "4" | "5"}${Digit}` | "60";

export type UtmCrsCode = `EPSG:${"326" | "327"}${UtmZoneDigits}`;
export type ProjectedCrsCode = "EPSG:3857" | "EPSG:5041" | "EPSG:5042" | UtmCrsCode;

/** Every code of SUPPORTED_CRS_CODES. */
export type CrsCode = "EPSG:4326" | "EPSG:4978" | "EPSG:4979" | ProjectedCrsCode;

/** The codes of transformCrs, whose x and y cannot hold three coordinates. */
export type TransformCrsCode = Exclude<CrsCode, "EPSG:4978" | "EPSG:4979">;

export type CrsKind = "geographic" | "geographic3D" | "geocentric" | "projected";

/** The coordinate names of each kind of CRS. */
export interface CrsAxesByKind {
  geographic: "latitude" | "longitude";
  geographic3D: "latitude" | "longitude" | "height";
  geocentric: "x" | "y" | "z";
  projected: "easting" | "northing";
}

export type CrsAxis = CrsAxesByKind[CrsKind];

/** Degrees; EPSG's area for which a CRS is meant. */
export interface AreaOfUse {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

export interface CrsDefinition<C extends string = CrsCode> {
  readonly code: C;
  /** EPSG name, e.g. "WGS 84 / UTM zone 36N". */
  readonly name: string;
  readonly kind: CrsKind;
  /** Property names of a point for transformPoint, in EPSG's axis order. */
  readonly axes: readonly CrsAxis[];
  readonly unit: "degree" | "metre" | "degree, metre";
  readonly datum: string;
  readonly areaOfUse: AreaOfUse;
}

/**
 * The kind of a CRS written as a literal ("EPSG:4326", "4326" or 4326). For a
 * plain string or number, or another spelling, any kind is possible.
 */
export type CrsKindOf<C extends string | number> =
  C extends "EPSG:4326" | "4326" | 4326 ? "geographic"
  : C extends "EPSG:4979" | "4979" | 4979 ? "geographic3D"
  : C extends "EPSG:4978" | "4978" | 4978 ? "geocentric"
  : C extends ProjectedCrsCode ? "projected"
  : `EPSG:${C}` extends ProjectedCrsCode ? "projected"
  : CrsKind;

type CoordinatesOnly<A extends CrsAxis> =
  & { readonly [Name in A]: NumberInput }
  & { readonly [Name in Exclude<CrsAxis, A>]?: undefined };

/**
 * A position for transformPoint: the CRS and exactly the coordinates of its
 * kind, e.g. `{ crs: "EPSG:4326", latitude: 39.9, longitude: 32.8 }`.
 */
export type CrsPointInput<C extends string | number = string | number> =
  & { readonly crs: C }
  & { [Kind in CrsKind]: CoordinatesOnly<CrsAxesByKind[Kind]> }[CrsKindOf<C>];

export interface GeographicCrsPoint {
  crs: "EPSG:4326";
  latitude: number;
  longitude: number;
}

export interface Geographic3DCrsPoint {
  crs: "EPSG:4979";
  latitude: number;
  longitude: number;
  /** Ellipsoidal height in metres. */
  height: number;
}

export interface GeocentricCrsPoint {
  crs: "EPSG:4978";
  x: number;
  y: number;
  z: number;
}

export interface ProjectedCrsPoint {
  crs: ProjectedCrsCode;
  easting: number;
  northing: number;
}

export interface CrsPointByKind {
  geographic: GeographicCrsPoint;
  geographic3D: Geographic3DCrsPoint;
  geocentric: GeocentricCrsPoint;
  projected: ProjectedCrsPoint;
}

/** Result of transformPoint; it can be passed in again. */
export type CrsPoint = CrsPointByKind[CrsKind];

/** {@link CrsPoint} for a target CRS written as a literal. */
export type CrsPointOf<C extends string | number> = CrsPointByKind[CrsKindOf<C>];

export interface CrsTransformResult {
  /** Normalised EPSG code. */
  source: TransformCrsCode;
  target: TransformCrsCode;
  /** Longitude or easting. */
  x: number;
  /** Latitude or northing. */
  y: number;
  /** At most eight decimals. */
  formattedX: string;
  formattedY: string;
}

// ------------------------------- CRSs of Türkiye (entry point "/turkiye")

type TurefProjected = 5253 | 5254 | 5255 | 5256 | 5257 | 5258 | 5259 | 5269 | 5270 | 5271 | 5272 | 5273 | 5274 | 5275;
type Ed50Projected =
  | 2206 | 2207 | 2208 | 2209 | 2210 | 2211 | 2212
  | 2319 | 2320 | 2321 | 2322 | 2323 | 2324 | 2325
  | 23035 | 23036 | 23037 | 23038;
type TurkiyeGeographic = 4230 | 4326 | 5252;
type TurkiyeGeographic3D = 4979 | 5251;
type TurkiyeGeocentric = 4978 | 5250;
type EpsgCode<N extends number> = `EPSG:${N}`;
/** The spellings of a code: 5254, "5254" and "EPSG:5254". */
type Spelled<N extends number> = N | `${N}` | `EPSG:${N}`;

export type TurkiyeProjectedCode = EpsgCode<TurefProjected | Ed50Projected>;

/** Every code of TURKIYE_CRS_CODES. */
export type TurkiyeCrsCode =
  | EpsgCode<TurkiyeGeographic | TurkiyeGeographic3D | TurkiyeGeocentric>
  | TurkiyeProjectedCode;

/** As {@link CrsKindOf}, for the codes of the Türkiye module. */
export type TurkiyeCrsKindOf<C extends string | number> =
  C extends Spelled<TurkiyeGeographic> ? "geographic"
  : C extends Spelled<TurkiyeGeographic3D> ? "geographic3D"
  : C extends Spelled<TurkiyeGeocentric> ? "geocentric"
  : C extends Spelled<TurefProjected | Ed50Projected> ? "projected"
  : CrsKind;

/**
 * A position for transformTurkiyePoint: the CRS and exactly the coordinates of
 * its kind, e.g. `{ crs: "EPSG:5254", northing: 4426048, easting: 744460 }`.
 */
export type TurkiyePointInput<C extends string | number = string | number> =
  & { readonly crs: C }
  & { [Kind in CrsKind]: CoordinatesOnly<CrsAxesByKind[Kind]> }[TurkiyeCrsKindOf<C>];

export interface TurkiyePointByKind {
  geographic: { crs: EpsgCode<TurkiyeGeographic>; latitude: number; longitude: number };
  geographic3D: { crs: EpsgCode<TurkiyeGeographic3D>; latitude: number; longitude: number; height: number };
  geocentric: { crs: EpsgCode<TurkiyeGeocentric>; x: number; y: number; z: number };
  projected: { crs: TurkiyeProjectedCode; easting: number; northing: number };
}

/**
 * What was done to a position: nothing but a conversion within one datum, or
 * EPSG:5261 between TUREF and WGS 84, which is accurate to 1 m.
 */
export type TurkiyeOperation =
  | { operation: null; accuracyMetres: 0 }
  | { operation: "EPSG:5261"; accuracyMetres: 1 };

/** Result of transformTurkiyePoint; it can be passed in again. */
export type TurkiyePoint = TurkiyePointByKind[CrsKind] & TurkiyeOperation;

/** {@link TurkiyePoint} for a target CRS written as a literal. */
export type TurkiyePointOf<C extends string | number> = TurkiyePointByKind[TurkiyeCrsKindOf<C>] & TurkiyeOperation;

// -------------------------------------------------------------- Geodesics

/** The WGS 84 constants of this library. */
export interface Wgs84Ellipsoid {
  readonly id: "WGS84";
  /** Semi-major axis, metres. */
  readonly a: number;
  /** Flattening. */
  readonly f: number;
  /** Semi-minor axis, metres. */
  readonly b: number;
  readonly utmScale: number;
  readonly upsScale: number;
}

export interface Ellipsoid {
  /** Name written into the result; "CUSTOM" when it is missing. */
  readonly id?: string | undefined;
  /** Semi-major axis, metres. */
  readonly a: number;
  /** Flattening, between -1 and 1. */
  readonly f: number;
  /** Semi-minor axis, metres; only checked against a (1 - f). */
  readonly b?: number | undefined;
}

/** A plain object; unknown keys are refused. */
export interface GeodesicOptions {
  /** Default WGS 84. */
  readonly ellipsoid?: Ellipsoid | undefined;
  /**
   * @deprecated Checked by the inverse problem as before, but not used by
   *   Karney's solver, which has its own stopping rules.
   */
  readonly tolerance?: number | undefined;
  /** @deprecated As `tolerance`. */
  readonly maxIterations?: number | undefined;
}

export interface GeodesicPathOptions extends GeodesicOptions {
  /**
   * Requested upper bound for a drawn segment, default 25 000 m. The
   * `maxPoints` cap can make `sampledMaximumSegmentMetres` larger.
   */
  readonly maxSegmentMetres?: number | undefined;
  /** 2 … 10001, default 2049. */
  readonly maxPoints?: number | undefined;
}

interface GeodesicBase {
  readonly distanceMetres: number;
  /**
   * More than one shortest geodesic joins the points: `lat1 + lat2 == 0`
   * exactly and either both points are poles, or |lon12| is exactly 180°, or
   * (for f > 0 only) |lon12| exceeds the cut locus 180 (1 - f A3(eps)
   * cos(beta1)) by more than 1e-9°. For f < 0 only the pole and exact-180°
   * conditions apply. A nearly antipodal but unique route is not ambiguous.
   */
  readonly ambiguous: boolean;
  /** `id` of the ellipsoid: "WGS84", yours, or "CUSTOM". */
  readonly ellipsoid: string;
  readonly algorithm: "ellipsoidal";
  /**
   * Longitude evaluations performed by the Newton/bisection loop (the loop
   * counter plus the final evaluation); 0 only for the identity result and the
   * closed-form meridional, equatorial and short-line paths.
   */
  readonly iterations: number;
  /** Arc length a12 on the auxiliary sphere. */
  readonly arcDegrees: number;
  /** Reduced length m12. */
  readonly reducedLengthMetres: number;
  /** Geodesic scale M12 (point 2 relative to point 1). */
  readonly geodesicScale12: number;
  /** Geodesic scale M21. */
  readonly geodesicScale21: number;
  /**
   * Area S12 between the geodesic and the equator: the counter-clockwise area
   * of the quadrilateral (lat1, lon1), (0, lon1), (0, lon2), (lat2, lon2), as
   * GeographicLib defines it. With exact antipodes all five describe the
   * returned route over the north pole.
   */
  readonly areaSquareMetres: number;
}

/** Inverse result of two different points. */
export interface DefinedGeodesicResult extends GeodesicBase {
  readonly azimuthDefined: true;
  readonly solver: "karney-inverse";
  /** Clockwise from north, [0, 360). */
  readonly initialBearingDegrees: number;
  readonly finalBearingDegrees: number;
  /**
   * How far either azimuth may be from the exact one: 1e-7 m / |m12| as an
   * angle (the contract's azimuth tolerance as an endpoint offset), at least
   * 1e-11° and at most 180°. Large only for nearly antipodal points, where the
   * azimuths depend on the last bits of the input.
   */
  readonly bearingUncertaintyDegrees: number;
  /**
   * How far areaSquareMetres may be from the exact value: the area swept
   * between two geodesics bearingUncertaintyDegrees apart, the angle in radians
   * times min(2 c^2, s12^2 / 2), plus 1e-14 c^2 of round-off (c the authalic
   * radius).
   */
  readonly areaUncertaintySquareMetres: number;
}

/** Inverse result of coincident points: no direction. */
export interface CoincidentGeodesicResult extends GeodesicBase {
  readonly azimuthDefined: false;
  readonly solver: "identity";
  readonly initialBearingDegrees: null;
  readonly finalBearingDegrees: null;
  readonly bearingUncertaintyDegrees: null;
  readonly areaUncertaintySquareMetres: null;
}

/** Test `azimuthDefined` before using the bearings. */
export type GeodesicResult = DefinedGeodesicResult | CoincidentGeodesicResult;

export interface DirectGeodesicResult {
  readonly latitude: number;
  readonly longitude: number;
  readonly finalBearingDegrees: number;
  readonly ellipsoid: string;
  readonly algorithm: "karney-direct";
  /** Always 0: the direct problem is closed form. */
  readonly iterations: 0;
  /** Arc length a12 on the auxiliary sphere. */
  readonly arcDegrees: number;
  /** Reduced length m12. */
  readonly reducedLengthMetres: number;
  /** Geodesic scale M12 (point 2 relative to point 1). */
  readonly geodesicScale12: number;
  /** Geodesic scale M21. */
  readonly geodesicScale21: number;
  /**
   * Area S12 between the geodesic and the equator: the counter-clockwise area
   * of the quadrilateral (lat1, lon1), (0, lon1), (0, lon2), (lat2, lon2), as
   * GeographicLib defines it.
   */
  readonly areaSquareMetres: number;
}

export interface PolylineMeasurement {
  readonly distanceMetres: number;
  readonly segmentCount: number;
  readonly ellipsoid: string;
  readonly algorithm: "ellipsoidal-segments";
  readonly segments: readonly GeodesicResult[];
}

/** `distanceMetres` is the measurement; `points` are drawing vertices only. */
export type GeodesicPath = GeodesicResult & {
  readonly points: readonly Readonly<NumericGeoPoint>[];
  readonly segmentCount: number;
  readonly sampledMaximumSegmentMetres: number;
};

// ----------------------------------------------------- Triaxial ellipsoid

/** Semiaxes with a >= b >= c > 0, in any one unit. */
export interface TriaxialEllipsoid {
  readonly a: number;
  readonly b: number;
  readonly c: number;
}

/** A plain object; unknown keys are refused. */
export interface TriaxialOptions {
  readonly ellipsoid: TriaxialEllipsoid;
}

/** Position given by the caller. */
export interface TriaxialPoint {
  /** Ellipsoidal latitude in degrees, -90 … 90. */
  readonly beta: NumberInput;
  /** Ellipsoidal longitude in degrees, -180 … 180. */
  readonly omega: NumberInput;
}

/**
 * Position returned by the library; omega in -180 … 180. A direct problem ends
 * in (-180, 180].
 */
export interface TriaxialCoordinate {
  readonly beta: number;
  readonly omega: number;
}

/**
 * Cartesian position given by the caller: ECEF metres, or for a triaxial
 * ellipsoid the unit of the semiaxes.
 */
export interface CartesianInput {
  readonly x: NumberInput;
  readonly y: NumberInput;
  readonly z: NumberInput;
}

export interface TriaxialInverseResult {
  /** Length of the shortest geodesic, in the unit of the semiaxes. */
  readonly distance: number;
  /**
   * Heading at the start, clockwise from the line of constant omega, [0, 360);
   * null for coincident points.
   */
  readonly initialAzimuthDegrees: number | null;
  /** Heading at the end; null for coincident points. */
  readonly finalAzimuthDegrees: number | null;
  /** Reduced length m12. */
  readonly reducedLength: number;
  /** Geodesic scale M12. */
  readonly geodesicScale12: number;
  /** Geodesic scale M21. */
  readonly geodesicScale21: number;
  /**
   * Several shortest geodesics exist between the points and the result is only
   * one of them; false for coincident points.
   */
  readonly ambiguous: boolean;
}

export interface TriaxialDirectResult extends TriaxialCoordinate {
  /** Heading at the end, [0, 360). */
  readonly finalAzimuthDegrees: number;
  /** Reduced length m12. */
  readonly reducedLength: number;
  /** Geodesic scale M12. */
  readonly geodesicScale12: number;
  /** Geodesic scale M21. */
  readonly geodesicScale21: number;
}

// Without this line a .d.ts file exports its private types too.
export {};
