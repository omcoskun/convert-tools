package io.github.omcoskun.converttools.coordinates.core;

import io.github.omcoskun.converttools.geodesy.Ellipsoid;

public final class Wgs84 {
    public static final String ID = Ellipsoid.WGS84.id();
    public static final double SEMI_MAJOR_AXIS =
            Ellipsoid.WGS84.semiMajorAxisMetres();
    public static final double FLATTENING = Ellipsoid.WGS84.flattening();
    public static final double SEMI_MINOR_AXIS =
            Ellipsoid.WGS84.semiMinorAxisMetres();
    public static final double UTM_SCALE = 0.9996;
    public static final double UPS_SCALE = 0.994;
    public static final double ECCENTRICITY_SQUARED =
            FLATTENING * (2 - FLATTENING);
    public static final double ECCENTRICITY =
            Math.sqrt(ECCENTRICITY_SQUARED);
    public static final double SECOND_ECCENTRICITY_SQUARED =
            ECCENTRICITY_SQUARED / (1 - ECCENTRICITY_SQUARED);
    /** Third flattening n = f / (2 − f). */
    public static final double THIRD_FLATTENING =
            FLATTENING / (2 - FLATTENING);

    private Wgs84() {
    }

    /** tan(χ) of the conformal latitude χ from tan(φ). */
    public static double conformalTangent(double tau) {
        return ConformalLatitude.tangent(tau, ECCENTRICITY);
    }

    /** Inverse of {@link #conformalTangent}: tan(φ) from tan(χ). */
    public static double inverseConformalTangent(double taup) {
        return ConformalLatitude.inverseTangent(
                taup, ECCENTRICITY, ECCENTRICITY_SQUARED);
    }
}
