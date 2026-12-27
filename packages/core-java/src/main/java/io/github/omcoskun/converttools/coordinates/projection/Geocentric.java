package io.github.omcoskun.converttools.coordinates.projection;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import io.github.omcoskun.converttools.coordinates.core.Angles;
import io.github.omcoskun.converttools.coordinates.core.CoordinateMath;
import io.github.omcoskun.converttools.coordinates.core.Wgs84;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;
import io.github.omcoskun.converttools.coordinates.model.GeocentricCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeodeticCoordinate;

/**
 * WGS 84 geodetic &lt;-&gt; Earth-Centred Earth-Fixed (ECEF) coordinates.
 *
 * <p>The forward conversion is the closed form given by EPSG Guidance Note
 * 7-2, section 2.2.1. The reverse conversion is a port of GeographicLib's
 * {@code Geocentric::IntReverse} (H. Vermeille, "An analytical method to
 * transform geocentric into geodetic coordinates", J. Geodesy 85(2),
 * 105-117 (2011), with C. F. F. Karney's changes for points near the centre
 * and the poles). Ported from GeographicLib 2.7 ({@code src/Geocentric.cpp},
 * {@code include/GeographicLib/Geocentric.hpp}; MIT/X11 licence,
 * Copyright (c) Charles Karney 2008-2022). Same algorithm as the JavaScript
 * core's {@code geodesy/ecef.js}.
 */
public final class Geocentric {
    private static final double E2 = Wgs84.ECCENTRICITY_SQUARED;
    private static final double E2M = 1 - E2;
    private static final double E2A = Math.abs(E2);
    private static final double E4A = E2 * E2;
    private static final double MAX_RADIUS =
            2 * Wgs84.SEMI_MAJOR_AXIS / Math.ulp(1.0);

    private Geocentric() {
    }

    /** Converts geodetic coordinates to ECEF; the height defaults to 0. */
    public static GeocentricCoordinate geodeticToEcef(
            double latitude,
            double longitude
    ) {
        return geodeticToEcef(latitude, longitude, 0);
    }

    /** Converts geodetic coordinates to ECEF Cartesian coordinates. */
    public static GeocentricCoordinate geodeticToEcef(
            double latitude,
            double longitude,
            double height
    ) {
        validateGeodetic(latitude, longitude, height);
        double[] phi = Angles.sincosd(latitude);
        double[] lambda = Angles.sincosd(longitude);
        double n = Wgs84.SEMI_MAJOR_AXIS
                / Math.sqrt(1 - E2 * phi[0] * phi[0]);
        double z = (E2M * n + height) * phi[0];
        double x = (n + height) * phi[1] * lambda[1];
        double y = (n + height) * phi[1] * lambda[0];
        return new GeocentricCoordinate(x, y, z);
    }

    /** Converts a position with a height to ECEF. */
    public static GeocentricCoordinate geodeticToEcef(
            GeodeticCoordinate position
    ) {
        return geodeticToEcef(
                position.latitude(), position.longitude(), position.height());
    }

    /** Converts a point to ECEF, with height 0. */
    public static GeocentricCoordinate geodeticToEcef(CoordinatePoint point) {
        return geodeticToEcef(point.latitude(), point.longitude(), 0);
    }

    /** Converts decimal text to ECEF, with the same parsing as the facade. */
    public static GeocentricCoordinate geodeticToEcef(
            String latitude,
            String longitude
    ) {
        return geodeticToEcef(latitude, longitude, "0");
    }

    /** Converts decimal text to ECEF, with the same parsing as the facade. */
    public static GeocentricCoordinate geodeticToEcef(
            String latitude,
            String longitude,
            String height
    ) {
        return geodeticToEcef(
                CoordinateMath.parseNumber(latitude, "Latitude"),
                CoordinateMath.parseNumber(longitude, "Longitude"),
                CoordinateMath.parseMetres(height, "Height")
        );
    }

    /**
     * Converts ECEF coordinates to geodetic coordinates. The result is the
     * solution with the smallest |height| (GeographicLib's convention).
     */
    public static GeodeticCoordinate ecefToGeodetic(
            double x,
            double y,
            double z
    ) {
        if (!Double.isFinite(x) || !Double.isFinite(y) || !Double.isFinite(z)) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER,
                    "Geocentric coordinates must be finite."
            );
        }

        // GeographicLib Geocentric::IntReverse (Vermeille 2011).
        double radius = hypot(x, y);
        double sinLambda = radius != 0 ? y / radius : 0;
        double cosLambda = radius != 0 ? x / radius : 1;
        double distance = hypot(radius, z); // distance to the centre
        double sinPhi;
        double cosPhi;
        if (distance > MAX_RADIUS) {
            // More than 12 million light years away: treat the earth as a
            // point and the distance above as the height. Scaling by 2 avoids
            // overflow when X and Y are finite but their hypot overflows.
            radius = hypot(x / 2, y / 2);
            sinLambda = radius != 0 ? y / 2 / radius : 0;
            cosLambda = radius != 0 ? x / 2 / radius : 1;
            double h = hypot(z / 2, radius);
            sinPhi = z / 2 / h;
            cosPhi = radius / h;
        } else if (E4A == 0) {
            // Spherical case. The origin maps to the north pole, as for an
            // ellipsoid.
            double h = hypot(distance == 0 ? 1 : z, radius);
            sinPhi = (distance == 0 ? 1 : z) / h;
            cosPhi = radius / h;
            distance -= Wgs84.SEMI_MAJOR_AXIS;
        } else {
            // Prolate spheroids are handled by swapping radius and z here and
            // by switching the arguments to atan2 at the end.
            double scaledRadius = radius / Wgs84.SEMI_MAJOR_AXIS;
            double scaledZ = z / Wgs84.SEMI_MAJOR_AXIS;
            double p = scaledRadius * scaledRadius;
            double q = E2M * scaledZ * scaledZ;
            double r = (p + q - E4A) / 6;
            if (Wgs84.FLATTENING < 0) {
                double swap = p;
                p = q;
                q = swap;
            }
            if (!(E4A * q == 0 && r <= 0)) {
                // Avoid division by zero when r = 0 by multiplying the
                // equations for s and t by r^3 and r, respectively.
                double s = E4A * p * q / 4; // s = r^3 * s
                double r2 = r * r;
                double r3 = r * r2;
                double disc = s * (2 * r3 + s);
                double u = r;
                if (disc >= 0) {
                    double t3 = s + r3;
                    // Pick the sign of the square root that maximises |T3|;
                    // this minimises cancellation. T3 = (r * t)^3.
                    t3 += t3 < 0 ? -Math.sqrt(disc) : Math.sqrt(disc);
                    double t = Math.cbrt(t3); // always the real root
                    u += t + (t != 0 ? r2 / t : 0);
                } else {
                    // T is complex, but u is real. Of the three cube roots,
                    // choose the one that avoids cancellation (disc < 0
                    // implies r < 0).
                    double angle = Math.atan2(Math.sqrt(-disc), -(s + r3));
                    u += 2 * r * Math.cos(angle / 3);
                }
                double v = Math.sqrt(u * u + E4A * q); // guaranteed positive
                // Avoid loss of accuracy when u < 0. Underflow does not occur
                // in e4 * q / (v - u) because u ~ e^4 when q is small and
                // u < 0.
                double uv = u < 0 ? E4A * q / (v - u) : u + v;
                // Guard against w going negative due to roundoff in uv - q.
                double w = Math.max(0, E2A * (uv - q) / (2 * v));
                // Rearrange k to avoid cancellation. Division by 0 is
                // impossible because uv > 0 and w >= 0.
                double k = uv / (Math.sqrt(uv + w * w) + w);
                double k1 = Wgs84.FLATTENING >= 0 ? k : k - E2;
                double k2 = Wgs84.FLATTENING >= 0 ? k + E2 : k;
                double d = k1 * radius / k2;
                double h = hypot(z / k1, radius / k2);
                sinPhi = z / k1 / h;
                cosPhi = radius / k2 / h;
                distance = (1 - E2M / k1) * hypot(d, z);
            } else {
                // e4 * q == 0 && r <= 0: k = 0 on the equatorial plane
                // (oblate) and k + e^2 = 0 on the rotation axis (prolate), so
                // take the limits.
                double zz = Math.sqrt((Wgs84.FLATTENING >= 0 ? E4A - p : p) / E2M);
                double xx = Math.sqrt(Wgs84.FLATTENING < 0 ? E4A - p : p);
                double h = hypot(zz, xx);
                sinPhi = zz / h;
                cosPhi = xx / h;
                if (z < 0) {
                    sinPhi = -sinPhi; // for tiny negative Z, not for prolate
                }
                distance = -Wgs84.SEMI_MAJOR_AXIS
                        * (Wgs84.FLATTENING >= 0 ? E2M : 1) * h / E2A;
            }
        }
        return new GeodeticCoordinate(
                Angles.atan2d(sinPhi, cosPhi),
                Angles.atan2d(sinLambda, cosLambda),
                distance
        );
    }

    /** Converts decimal text to geodetic coordinates. */
    public static GeodeticCoordinate ecefToGeodetic(
            String x,
            String y,
            String z
    ) {
        return ecefToGeodetic(
                CoordinateMath.parseMetres(x, "X"),
                CoordinateMath.parseMetres(y, "Y"),
                CoordinateMath.parseMetres(z, "Z")
        );
    }

    // C libm's hypot (used by GeographicLib) rounds x*x + y*y directly at the
    // magnitudes of this API. The middle branch keeps that behaviour where
    // both squares are representable; outside it, scaling by the larger
    // magnitude is safe over the whole double range (tiny squares would
    // underflow, huge ones would overflow).
    private static double hypot(double x, double y) {
        double ax = Math.abs(x);
        double ay = Math.abs(y);
        double scale = Math.max(ax, ay);
        if (scale == 0) {
            return 0;
        }
        if (scale >= 1e-150 && scale <= 1e150) {
            return Math.sqrt(x * x + y * y);
        }
        double ratio = Math.min(ax, ay) / scale;
        return scale * Math.sqrt(1 + ratio * ratio);
    }

    private static void validateGeodetic(
            double latitude,
            double longitude,
            double height
    ) {
        if (!Double.isFinite(latitude)) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER,
                    "Latitude is not finite."
            );
        }
        if (latitude < -90 || latitude > 90) {
            throw new ConvertToolsException(ErrorCode.LATITUDE_OUT_OF_RANGE,
                    "Latitude must be between -90 and 90."
            );
        }
        if (!Double.isFinite(longitude)) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER,
                    "Longitude is not finite."
            );
        }
        if (longitude < -180 || longitude > 180) {
            throw new ConvertToolsException(ErrorCode.LONGITUDE_OUT_OF_RANGE,
                    "Longitude must be between -180 and 180."
            );
        }
        if (!Double.isFinite(height)) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER,
                    "Height is not finite."
            );
        }
    }
}
