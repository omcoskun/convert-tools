package io.github.omcoskun.converttools.coordinates.model;

/**
 * How a UTM or UPS grid lies at one point.
 *
 * @param zone               1 to 60, or 0 for UPS
 * @param north              true for the northern hemisphere
 * @param convergenceDegrees meridian convergence: the bearing of grid north,
 *                           clockwise from true north, so that grid bearing =
 *                           true bearing − convergence. At a pole true north is
 *                           that of the longitude the point was given with
 * @param scale              length in the grid divided by length on the
 *                           ellipsoid
 */
public record GridFactors(
        int zone,
        boolean north,
        double convergenceDegrees,
        double scale
) {
}
