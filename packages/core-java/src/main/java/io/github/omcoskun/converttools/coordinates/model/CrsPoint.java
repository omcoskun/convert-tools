package io.github.omcoskun.converttools.coordinates.model;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import io.github.omcoskun.converttools.coordinates.turkiye.TurkiyeCrs;

import java.util.Objects;

/**
 * A position in a named coordinate reference system. A coordinate is read by
 * its name. Which names a point has follows from its system (see
 * {@link CrsKind}, the kinds of the EPSG dataset); reading any other one
 * throws INVALID_ARGUMENT.
 *
 * <p>Every factory takes latitude before longitude and easting before
 * northing. Two swapped numbers that are both in range are not noticed.
 *
 * <p>A factory checks the code and that the numbers are finite. Whether the
 * position lies inside the system is checked by the transformation:
 * {@code CrsTransformer.transform(CrsPoint, String)}, or for the codes that
 * only {@link TurkiyeCrs} has, {@code TurkiyeCrs.transform}.
 */
public final class CrsPoint {
    private final CrsDefinition crs;
    private final double first;
    private final double second;
    private final double third; // 0 for two coordinates

    private CrsPoint(
            CrsDefinition crs,
            double first,
            double second,
            double third
    ) {
        this.crs = crs;
        this.first = first;
        this.second = second;
        this.third = third;
    }

    /** Latitude and longitude in degrees, in a system such as EPSG:4326. */
    public static CrsPoint geographic(
            String crs,
            double latitude,
            double longitude
    ) {
        return new CrsPoint(
                definition(crs, CrsKind.GEOGRAPHIC),
                finite(latitude, "Latitude"),
                finite(longitude, "Longitude"),
                0
        );
    }

    /**
     * Latitude and longitude in degrees and ellipsoidal height in metres, in a
     * system such as EPSG:4979.
     */
    public static CrsPoint geographic3D(
            String crs,
            double latitude,
            double longitude,
            double height
    ) {
        return new CrsPoint(
                definition(crs, CrsKind.GEOGRAPHIC_3D),
                finite(latitude, "Latitude"),
                finite(longitude, "Longitude"),
                finite(height, "Height")
        );
    }

    /**
     * Earth-Centred Earth-Fixed coordinates in metres, in a system such as
     * EPSG:4978.
     */
    public static CrsPoint geocentric(
            String crs,
            double x,
            double y,
            double z
    ) {
        return new CrsPoint(
                definition(crs, CrsKind.GEOCENTRIC),
                finite(x, "X"),
                finite(y, "Y"),
                finite(z, "Z")
        );
    }

    /**
     * Easting and northing in metres, in a projected system such as
     * EPSG:32636.
     */
    public static CrsPoint projected(
            String crs,
            double easting,
            double northing
    ) {
        return new CrsPoint(
                definition(crs, CrsKind.PROJECTED),
                finite(easting, "Easting"),
                finite(northing, "Northing"),
                0
        );
    }

    /** The code of the system, written as "EPSG:4326". */
    public String crs() {
        return crs.code();
    }

    public CrsKind kind() {
        return crs.kind();
    }

    public double latitude() {
        return coordinate("latitude", isGeographic(), first);
    }

    public double longitude() {
        return coordinate("longitude", isGeographic(), second);
    }

    /** Ellipsoidal height in metres. */
    public double height() {
        return coordinate("height", kind() == CrsKind.GEOGRAPHIC_3D, third);
    }

    public double easting() {
        return coordinate("easting", kind() == CrsKind.PROJECTED, first);
    }

    public double northing() {
        return coordinate("northing", kind() == CrsKind.PROJECTED, second);
    }

    public double x() {
        return coordinate("x", kind() == CrsKind.GEOCENTRIC, first);
    }

    public double y() {
        return coordinate("y", kind() == CrsKind.GEOCENTRIC, second);
    }

    public double z() {
        return coordinate("z", kind() == CrsKind.GEOCENTRIC, third);
    }

    /** Same system and same numbers, compared as in a record: 0 is not -0. */
    @Override
    public boolean equals(Object other) {
        return other instanceof CrsPoint point
                && crs().equals(point.crs())
                && Double.compare(first, point.first) == 0
                && Double.compare(second, point.second) == 0
                && Double.compare(third, point.third) == 0;
    }

    @Override
    public int hashCode() {
        return Objects.hash(crs(), first, second, third);
    }

    @Override
    public String toString() {
        String coordinates = switch (kind()) {
            case GEOGRAPHIC -> "latitude=" + first + ", longitude=" + second;
            case GEOGRAPHIC_3D -> "latitude=" + first + ", longitude=" + second
                    + ", height=" + third;
            case GEOCENTRIC -> "x=" + first + ", y=" + second + ", z=" + third;
            case PROJECTED -> "easting=" + first + ", northing=" + second;
        };
        return "CrsPoint[crs=" + crs() + ", " + coordinates + "]";
    }

    private boolean isGeographic() {
        return kind() == CrsKind.GEOGRAPHIC || kind() == CrsKind.GEOGRAPHIC_3D;
    }

    private double coordinate(String name, boolean present, double value) {
        if (!present) {
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT,
                    "A point in " + crs() + " has no " + name + "; it has "
                            + String.join(", ", crs.axes()) + "."
            );
        }
        return value;
    }

    private static CrsDefinition definition(String crs, CrsKind kind) {
        if (crs == null) {
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT,
                    "A point needs a crs such as EPSG:4326."
            );
        }
        CrsDefinition definition = find(crs);
        if (definition.kind() != kind) {
            // Latitude, longitude and height with the code of the system
            // without height is the usual mistake, so name the other code.
            String hint = kind != CrsKind.GEOGRAPHIC_3D ? ""
                    : switch (definition.code()) {
                        case "EPSG:4326" ->
                                " With a height, the system is EPSG:4979.";
                        case "EPSG:5252" ->
                                " With a height, the system is EPSG:5251.";
                        default -> "";
                    };
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT,
                    "Use CrsPoint." + factory(definition.kind()) + " for "
                            + definition.code() + "." + hint
            );
        }
        return definition;
    }

    private static CrsDefinition find(String crs) {
        CrsDefinition definition = CrsCatalog.findOrNull(crs);
        if (definition != null) {
            return definition;
        }
        try {
            return TurkiyeCrs.describe(crs);
        } catch (ConvertToolsException unknown) {
            return CrsCatalog.find(crs); // throws, with the general message
        }
    }

    private static String factory(CrsKind kind) {
        return switch (kind) {
            case GEOGRAPHIC -> "geographic(crs, latitude, longitude)";
            case GEOGRAPHIC_3D ->
                    "geographic3D(crs, latitude, longitude, height)";
            case GEOCENTRIC -> "geocentric(crs, x, y, z)";
            case PROJECTED -> "projected(crs, easting, northing)";
        };
    }

    private static double finite(double value, String name) {
        if (!Double.isFinite(value)) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER,
                    name + " is not finite."
            );
        }
        return value;
    }
}
