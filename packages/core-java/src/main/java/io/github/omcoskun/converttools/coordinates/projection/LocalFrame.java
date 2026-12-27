package io.github.omcoskun.converttools.coordinates.projection;

import io.github.omcoskun.converttools.coordinates.core.Angles;
import io.github.omcoskun.converttools.coordinates.model.EnuCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeocentricCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeodeticCoordinate;
import io.github.omcoskun.converttools.coordinates.model.NedCoordinate;

/**
 * Local Cartesian coordinates around an origin on WGS 84: east, north and up
 * (ENU) or north, east and down (NED), in metres. The plane of east and north
 * touches the ellipsoid at the origin, or is parallel to that plane when the
 * origin has a height; away from it the ground falls below the plane, by 8 cm
 * at 1 km and 785 m at 100 km. At a pole, north and east follow from the
 * longitude the origin was given with.
 *
 * <p>Port of GeographicLib 2.7 {@code LocalCartesian}
 * ({@code src/LocalCartesian.cpp} and {@code Geocentric::Rotation};
 * MIT/X11 licence, Copyright (c) Charles Karney 2008-2022). Same algorithm as
 * the JavaScript core's {@code createLocalFrame}. A frame cannot change, so
 * threads can share it.
 */
public final class LocalFrame {
    private final GeodeticCoordinate origin;
    private final GeocentricCoordinate centre;
    private final double sinPhi;
    private final double cosPhi;
    private final double sinLambda;
    private final double cosLambda;

    private LocalFrame(GeodeticCoordinate origin) {
        this.origin = origin;
        this.centre = Geocentric.geodeticToEcef(origin);
        double[] phi = Angles.sincosd(origin.latitude());
        double[] lambda = Angles.sincosd(origin.longitude());
        this.sinPhi = phi[0];
        this.cosPhi = phi[1];
        this.sinLambda = lambda[0];
        this.cosLambda = lambda[1];
    }

    /** The frame whose coordinates are 0, 0, 0 at the origin. */
    public static LocalFrame at(GeodeticCoordinate origin) {
        return new LocalFrame(origin);
    }

    public GeodeticCoordinate origin() {
        return origin;
    }

    public EnuCoordinate toEnu(GeodeticCoordinate point) {
        return ecefToEnu(Geocentric.geodeticToEcef(point));
    }

    public GeodeticCoordinate fromEnu(EnuCoordinate enu) {
        GeocentricCoordinate ecef = enuToEcef(enu);
        return Geocentric.ecefToGeodetic(ecef.x(), ecef.y(), ecef.z());
    }

    public NedCoordinate toNed(GeodeticCoordinate point) {
        return ned(toEnu(point));
    }

    public GeodeticCoordinate fromNed(NedCoordinate ned) {
        return fromEnu(enu(ned));
    }

    public EnuCoordinate ecefToEnu(GeocentricCoordinate ecef) {
        double x = ecef.x() - centre.x();
        double y = ecef.y() - centre.y();
        double z = ecef.z() - centre.z();
        // The leading 0 keeps a result of 0 from being written as -0.
        return new EnuCoordinate(
                0 - sinLambda * x + cosLambda * y,
                0 - cosLambda * sinPhi * x - sinLambda * sinPhi * y + cosPhi * z,
                0 + cosLambda * cosPhi * x + sinLambda * cosPhi * y + sinPhi * z
        );
    }

    public GeocentricCoordinate enuToEcef(EnuCoordinate enu) {
        double e = enu.east();
        double n = enu.north();
        double u = enu.up();
        return new GeocentricCoordinate(
                centre.x() - sinLambda * e - cosLambda * sinPhi * n
                        + cosLambda * cosPhi * u,
                centre.y() + cosLambda * e - sinLambda * sinPhi * n
                        + sinLambda * cosPhi * u,
                centre.z() + cosPhi * n + sinPhi * u
        );
    }

    public NedCoordinate ecefToNed(GeocentricCoordinate ecef) {
        return ned(ecefToEnu(ecef));
    }

    public GeocentricCoordinate nedToEcef(NedCoordinate ned) {
        return enuToEcef(enu(ned));
    }

    private static NedCoordinate ned(EnuCoordinate enu) {
        return new NedCoordinate(enu.north(), enu.east(), 0 - enu.up());
    }

    private static EnuCoordinate enu(NedCoordinate ned) {
        return new EnuCoordinate(ned.east(), ned.north(), 0 - ned.down());
    }
}
