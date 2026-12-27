package io.github.omcoskun.converttools.coordinates.projection;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import io.github.omcoskun.converttools.TextInput;
import io.github.omcoskun.converttools.coordinates.core.Angles;
import io.github.omcoskun.converttools.coordinates.core.CoordinateMath;
import io.github.omcoskun.converttools.coordinates.core.Wgs84;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;
import io.github.omcoskun.converttools.coordinates.model.CrsTransformation;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;

import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class CrsTransformer {
    public static final List<String> SUPPORTED_CRS = List.of(
            "EPSG:4326",
            "EPSG:3857",
            "EPSG:32601–EPSG:32660",
            "EPSG:32701–EPSG:32760",
            "EPSG:5041",
            "EPSG:5042"
    );

    private static final Set<Integer> SUPPORTED_FIXED_CODES =
            Set.of(4326, 3857, 5041, 5042);
    private static final Pattern EPSG = Pattern.compile("(?:EPSG:)?(\\d+)");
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
        return new CrsTransformation(
                source.code(),
                target.code(),
                result[0],
                result[1],
                CoordinateMath.compactNumber(result[0], 8),
                CoordinateMath.compactNumber(result[1], 8)
        );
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

    private static Definition definition(String value) {
        Matcher matcher = EPSG.matcher(
                TextInput.upperAscii(TextInput.strip(value))
        );
        if (!matcher.matches()) {
            throw new ConvertToolsException(ErrorCode.UNSUPPORTED_CRS,
                    "Use an EPSG code such as EPSG:4326."
            );
        }
        int number;
        try {
            number = Integer.parseInt(matcher.group(1));
        } catch (NumberFormatException error) {
            throw new ConvertToolsException(ErrorCode.UNSUPPORTED_CRS,
                    "EPSG code is outside the supported range.",
                    error
            );
        }
        boolean utmNorth = number >= 32601 && number <= 32660;
        boolean utmSouth = number >= 32701 && number <= 32760;
        if (!SUPPORTED_FIXED_CODES.contains(number)
                && !utmNorth
                && !utmSouth) {
            throw new ConvertToolsException(ErrorCode.UNSUPPORTED_CRS,
                    "Projection definition is not available: "
                            + "EPSG:"
                            + matcher.group(1)
                            + "."
            );
        }
        return new Definition("EPSG:" + number, number);
    }

    private record Definition(String code, int number) {
    }
}
