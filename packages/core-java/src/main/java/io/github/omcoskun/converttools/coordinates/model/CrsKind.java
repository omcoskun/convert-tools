package io.github.omcoskun.converttools.coordinates.model;

/** What the coordinates of a coordinate reference system are. */
public enum CrsKind {
    /** Latitude and longitude in degrees. */
    GEOGRAPHIC,
    /** Latitude and longitude in degrees, ellipsoidal height in metres. */
    GEOGRAPHIC_3D,
    /** Earth-Centred Earth-Fixed x, y and z in metres. */
    GEOCENTRIC,
    /** Easting and northing in metres. */
    PROJECTED
}
