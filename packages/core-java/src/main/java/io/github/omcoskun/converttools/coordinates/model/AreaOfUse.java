package io.github.omcoskun.converttools.coordinates.model;

/**
 * The area for which the EPSG dataset defines a coordinate reference system,
 * in degrees. It informs; the conversions have their own, exact limits.
 */
public record AreaOfUse(double west, double south, double east, double north) {
}
