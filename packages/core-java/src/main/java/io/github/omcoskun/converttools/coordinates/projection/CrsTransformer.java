package io.github.omcoskun.converttools.coordinates.projection;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import io.github.omcoskun.converttools.coordinates.core.Angles;
import io.github.omcoskun.converttools.coordinates.core.CoordinateMath;
import io.github.omcoskun.converttools.coordinates.core.Wgs84;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;
import io.github.omcoskun.converttools.coordinates.model.CrsCatalog;
import io.github.omcoskun.converttools.coordinates.model.CrsDefinition;
import io.github.omcoskun.converttools.coordinates.model.CrsKind;
import io.github.omcoskun.converttools.coordinates.model.CrsPoint;
import io.github.omcoskun.converttools.coordinates.model.CrsTransformation;
import io.github.omcoskun.converttools.coordinates.model.GeocentricCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeodeticCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;

import java.util.List;
import java.util.Objects;

public final class CrsTransformer {
    // No real position lies this far below the ellipsoid (the deepest sea is
    // 11 km). ECEF in kilometres does, and so does 0, 0, 0: with the height
    // dropped they would look like places near a pole.
    private static final double LOWEST_HEIGHT = -100_000; // metres

    /**
     * What the calls with x and y take, as text to show. The UTM zones are
     * written as two ranges; {@link #SUPPORTED_CRS_CODES} has single codes.
     */
    public static final List<String> SUPPORTED_CRS = List.of(
            "EPSG:4326",
            "EPSG:3857",
            "EPSG:32601–EPSG:32660",
            "EPSG:32701–EPSG:32760",
            "EPSG:5041",
            "EPSG:5042"
    );

    /**
     * Every single code {@link #transform(CrsPoint, String)} takes, ascending
     * by number: those of {@link #SUPPORTED_CRS}, EPSG:4978 and EPSG:4979.
     */
    public static final List<String> SUPPORTED_CRS_CODES = CrsCatalog.CODES;

    private static final double WEB_MERCATOR_MAX_LATITUDE =
            85.0511287798066;
    private static final double WEB_MERCATOR_LIMIT =
            Math.PI * Wgs84.SEMI_MAJOR_AXIS;
    // The edge of the world is often written rounded, as 20037508.34278925,
    // which is a few nanometres outside. The UTM and UPS grids have the same
    // slack.
    private static final double WEB_MERCATOR_SLACK = 1e-6; // metres

    private CrsTransformer() {
    }

    public static String normalizeEpsg(String value) {
        return definition(value).code();
    }

    public static String normalizeEpsg(int value) {
        return definition(Integer.toString(value)).code();
    }

    /**
     * True when the text names one of {@link #SUPPORTED_CRS_CODES}, written as
     * "EPSG:4326" or "4326". False for any other text and for null.
     */
    public static boolean isSupported(String value) {
        try {
            CrsCatalog.find(value);
            return true;
        } catch (ConvertToolsException error) {
            return false;
        }
    }

    /**
     * Name, kind, axes, unit, datum and area of use of a system, from the EPSG
     * dataset.
     *
     * @throws ConvertToolsException UNSUPPORTED_CRS for an unknown code
     */
    public static CrsDefinition describe(String value) {
        return CrsCatalog.find(value);
    }

    /**
     * Writes a position in another coordinate reference system. The numbers
     * are those of the calls with x and y and of {@link Geocentric}; the same
     * system gives the point itself, after the same checks.
     *
     * <p>From three coordinates to two the height is dropped, which is what
     * EPSG's conversion from 3D to 2D does. A point more than 100 km below the
     * ellipsoid is refused then with OUTSIDE_CRS_DOMAIN, because it comes from
     * ECEF in the wrong unit or from 0, 0, 0. From two to three is refused with
     * INVALID_ARGUMENT, because the position has no height: when height 0 is
     * meant, start from {@code CrsPoint.geographic3D("EPSG:4979", latitude,
     * longitude, 0)}.
     */
    public static CrsPoint transform(CrsPoint point, String targetCrs) {
        Objects.requireNonNull(point, "point");
        CrsDefinition target = CrsCatalog.find(targetCrs);
        // Without this, latitude and longitude of TUREF would pass as WGS 84.
        if (!isSupported(point.crs())) {
            throw new ConvertToolsException(ErrorCode.UNSUPPORTED_CRS,
                    "For a point in " + point.crs()
                            + " use TurkiyeCrs.transform."
            );
        }
        CrsPoint result = hasThreeCoordinates(point.kind())
                ? fromThreeCoordinates(point, target)
                : fromTwoCoordinates(point, target);
        // The checks have run. A round trip through latitude and longitude
        // would move the numbers by nanometres.
        return point.crs().equals(target.code()) ? point : result;
    }

    private static CrsPoint fromTwoCoordinates(
            CrsPoint point,
            CrsDefinition target
    ) {
        if (hasThreeCoordinates(target.kind())) {
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT,
                    "A position in " + point.crs() + " has no height, and "
                            + target.code() + " needs one. Start from "
                            + "EPSG:4979 with height 0 if that is meant."
            );
        }
        boolean geographic = point.kind() == CrsKind.GEOGRAPHIC;
        return flatPoint(
                point.crs(),
                target,
                geographic ? point.longitude() : point.easting(),
                geographic ? point.latitude() : point.northing()
        );
    }

    private static CrsPoint fromThreeCoordinates(
            CrsPoint point,
            CrsDefinition target
    ) {
        GeodeticCoordinate position = point.kind() == CrsKind.GEOCENTRIC
                ? Geocentric.ecefToGeodetic(point.x(), point.y(), point.z())
                : new GeodeticCoordinate(
                        point.latitude(), point.longitude(), point.height());
        if (position.height() < LOWEST_HEIGHT
                && !hasThreeCoordinates(target.kind())) {
            throw new ConvertToolsException(ErrorCode.OUTSIDE_CRS_DOMAIN,
                    "The point is more than 100 km below the ellipsoid, which "
                            + target.code() + " cannot show. x, y and z are "
                            + "metres."
            );
        }
        return switch (target.kind()) {
            case GEOCENTRIC -> {
                GeocentricCoordinate result =
                        Geocentric.geodeticToEcef(position);
                yield CrsPoint.geocentric(
                        target.code(), result.x(), result.y(), result.z());
            }
            case GEOGRAPHIC_3D -> CrsPoint.geographic3D(
                    target.code(),
                    position.latitude(),
                    position.longitude(),
                    position.height()
            );
            case GEOGRAPHIC, PROJECTED -> flatPoint(
                    "EPSG:4326",
                    target,
                    position.longitude(),
                    position.latitude()
            );
        };
    }

    private static CrsPoint flatPoint(
            String source,
            CrsDefinition target,
            double x,
            double y
    ) {
        double[] result =
                convert(definition(source), definition(target.code()), x, y);
        return target.kind() == CrsKind.GEOGRAPHIC
                ? CrsPoint.geographic(target.code(), result[1], result[0])
                : CrsPoint.projected(target.code(), result[0], result[1]);
    }

    private static boolean hasThreeCoordinates(CrsKind kind) {
        return kind == CrsKind.GEOCENTRIC || kind == CrsKind.GEOGRAPHIC_3D;
    }

    public static CrsTransformation transform(
            String sourceValue,
            String targetValue,
            String xValue,
            String yValue
    ) {
        Definition source = definition(sourceValue);
        Definition target = definition(targetValue);
        boolean degrees = source.number() == 4326;
        return transform(
                source,
                target,
                degrees
                        ? CoordinateMath.parseNumber(xValue, "X")
                        : CoordinateMath.parseMetres(xValue, "X"),
                degrees
                        ? CoordinateMath.parseNumber(yValue, "Y")
                        : CoordinateMath.parseMetres(yValue, "Y")
        );
    }

    public static CrsTransformation transform(
            String sourceValue,
            String targetValue,
            double x,
            double y
    ) {
        return transform(definition(sourceValue), definition(targetValue), x, y);
    }

    private static CrsTransformation transform(
            Definition source,
            Definition target,
            double x,
            double y
    ) {
        double[] result = convert(source, target, x, y);
        return new CrsTransformation(
                source.code(),
                target.code(),
                result[0],
                result[1],
                CoordinateMath.compactNumber(result[0], 8),
                CoordinateMath.compactNumber(result[1], 8)
        );
    }

    private static double[] convert(
            Definition source,
            Definition target,
            double x,
            double y
    ) {
        if (!Double.isFinite(x) || !Double.isFinite(y)) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER,
                    "X and Y must be finite."
            );
        }
        CoordinatePoint point = toWgs84(source, x, y);
        double[] result = fromWgs84(target, point);
        if (!Double.isFinite(result[0]) || !Double.isFinite(result[1])) {
            throw new ConvertToolsException(ErrorCode.OUTSIDE_CRS_DOMAIN,
                    "The transformation did not produce finite coordinates."
            );
        }
        return result;
    }

    private static double clampToWebMercator(double value) {
        return Math.max(-WEB_MERCATOR_LIMIT, Math.min(WEB_MERCATOR_LIMIT, value));
    }

    private static CoordinatePoint toWgs84(
            Definition definition,
            double x,
            double y
    ) {
        int number = definition.number();
        if (number == 4326) {
            return new CoordinatePoint(y, x);
        }
        if (number == 3857) {
            double limit = WEB_MERCATOR_LIMIT + WEB_MERCATOR_SLACK;
            if (Math.abs(x) > limit || Math.abs(y) > limit) {
                throw new ConvertToolsException(ErrorCode.OUTSIDE_CRS_DOMAIN,
                        "X or Y is outside the Web Mercator domain."
                );
            }
            double longitude = Math.max(
                    -180,
                    Math.min(
                            180,
                            x
                                    / Wgs84.SEMI_MAJOR_AXIS
                                    * CoordinateMath.RADIAN
                    )
            );
            double latitude = (2 * Math.atan(
                    Math.exp(clampToWebMercator(y) / Wgs84.SEMI_MAJOR_AXIS)
            ) - Math.PI / 2) * CoordinateMath.RADIAN;
            return new CoordinatePoint(latitude, longitude);
        }
        if (number >= 32601 && number <= 32660) {
            return UtmUps.utmInverse(number - 32600, true, x, y);
        }
        if (number >= 32701 && number <= 32760) {
            return UtmUps.utmInverse(number - 32700, false, x, y);
        }
        return UtmUps.upsInverse(number == 5041, x, y);
    }

    private static double[] fromWgs84(
            Definition definition,
            CoordinatePoint point
    ) {
        int number = definition.number();
        if (number == 4326) {
            return new double[]{point.longitude(), point.latitude()};
        }
        if (number == 3857) {
            if (Math.abs(point.latitude())
                    > WEB_MERCATOR_MAX_LATITUDE) {
                throw new ConvertToolsException(ErrorCode.OUTSIDE_CRS_DOMAIN,
                        "Latitude is outside the Web Mercator domain."
                );
            }
            // asinh(tan φ) keeps full accuracy at the equator (exactly 0) and
            // near the edges, where log(tan(π/4 + φ/2)) loses up to 34 nm.
            double y = Wgs84.SEMI_MAJOR_AXIS
                    * Angles.asinh(Angles.tand(point.latitude()));
            return new double[]{
                    Wgs84.SEMI_MAJOR_AXIS
                            * point.longitude()
                            * CoordinateMath.DEGREE,
                    clampToWebMercator(y)
            };
        }
        if (number >= 32601 && number <= 32660) {
            if (point.latitude() < 0) {
                throw new ConvertToolsException(ErrorCode.OUTSIDE_UTM_DOMAIN,
                        "A northern UTM CRS cannot encode a southern point."
                );
            }
            GridCoordinate grid = UtmUps.utmForward(
                    point.latitude(),
                    point.longitude(),
                    number - 32600,
                    true
            );
            return new double[]{grid.easting(), grid.northing()};
        }
        if (number >= 32701 && number <= 32760) {
            if (point.latitude() > 0) {
                throw new ConvertToolsException(ErrorCode.OUTSIDE_UTM_DOMAIN,
                        "A southern UTM CRS cannot encode a northern point."
                );
            }
            GridCoordinate grid = UtmUps.utmForward(
                    point.latitude(),
                    point.longitude(),
                    number - 32700,
                    false
            );
            return new double[]{grid.easting(), grid.northing()};
        }
        boolean north = number == 5041;
        GridCoordinate grid = UtmUps.upsForward(
                point.latitude(),
                point.longitude(),
                north
        );
        return new double[]{grid.easting(), grid.northing()};
    }

    /** The system of a call with x and y. */
    private static Definition definition(String value) {
        CrsDefinition crs = CrsCatalog.find(
                Objects.requireNonNull(value, "crs"));
        if (hasThreeCoordinates(crs.kind())) {
            throw new ConvertToolsException(ErrorCode.UNSUPPORTED_CRS,
                    crs.code() + " has three coordinates, which x and y "
                            + "cannot hold. Use transform(CrsPoint, String)."
            );
        }
        return new Definition(
                crs.code(),
                Integer.parseInt(crs.code().substring("EPSG:".length()))
        );
    }

    private record Definition(String code, int number) {
    }
}
