package io.github.omcoskun.converttools.coordinates.projection;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import io.github.omcoskun.converttools.coordinates.core.Angles;
import io.github.omcoskun.converttools.coordinates.core.TransverseMercator;
import io.github.omcoskun.converttools.coordinates.core.Wgs84;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GridFactors;
import io.github.omcoskun.converttools.geodesy.Ellipsoid;

/**
 * UTM and UPS on WGS 84.
 *
 * <p>UTM is the transverse Mercator projection of {@link TransverseMercator}
 * with k0 = 0.9996. UPS is the polar stereographic projection with k0 = 0.994.
 * Zone selection follows NGA.SIG.0012 and GeographicLib's
 * UTMUPS::StandardZone, including longitude +180° belonging to zone 1.
 * Same algorithm as the JavaScript core's {@code projections/utm-ups.js}.
 */
public final class UtmUps {
    private static final double UTM_FALSE_EASTING = 500000;
    private static final double UTM_FALSE_NORTHING = 10000000;
    private static final double UPS_FALSE_ORIGIN = 2000000;
    private static final double UTM_LATITUDE_SLACK = 1e-9; // degrees
    // A point at 80°S or 84°N written with millimetres lies up to 0.5 mm beyond it.
    private static final double UTM_INVERSE_SLACK = 1e-8; // degrees
    private static final double UTM_GRID_SLACK = 1e-6; // metres
    private static final double UPS_LIMIT_LATITUDE = 60;

    private static final TransverseMercator UTM =
            new TransverseMercator(Ellipsoid.WGS84, Wgs84.UTM_SCALE);

    private static final double POLAR_C = (1 - Wgs84.FLATTENING)
            * Math.exp(Wgs84.ECCENTRICITY * Angles.atanh(Wgs84.ECCENTRICITY));
    private static final double POLAR_SCALE =
            2 * Wgs84.UPS_SCALE * Wgs84.SEMI_MAJOR_AXIS / POLAR_C;
    // The inverse accepts grid points up to 1 µm beyond the 60° circle so that
    // a forward-projected boundary point survives the false-origin rounding.
    private static final double UPS_MAXIMUM_RADIUS =
            polarRadius(UPS_LIMIT_LATITUDE) + 1e-6;

    private UtmUps() {
    }

    private static boolean isNegative(double value) {
        return Double.doubleToRawLongBits(value) < 0;
    }

    /**
     * True when a projected point lies on the 1 000 km × 10 000 km UTM grid
     * (with a micrometre of slack). A single conjunction so that NaN and the
     * infinities are rejected.
     */
    private static boolean isInsideUtmGrid(double easting, double northing) {
        return easting >= -UTM_GRID_SLACK
                && easting <= 1000000 + UTM_GRID_SLACK
                && northing >= -UTM_GRID_SLACK
                && northing <= 10000000 + UTM_GRID_SLACK;
    }

    /** MGRS/UTM latitude band index in [-10, 9] (C = -10 … X = 9). */
    public static int latitudeBandIndex(double latitude) {
        int integerLatitude = (int) Math.floor(latitude);
        return Math.max(-10, Math.min(9, (integerLatitude + 80) / 8 - 10));
    }

    /**
     * Standard UTM zone, or 0 where UPS applies (below 80°S or at/above
     * 84°N), including the Norway and Svalbard exceptions. Longitude +180°
     * belongs to zone 1.
     */
    public static int standardUtmZone(double latitude, double longitude) {
        new CoordinatePoint(latitude, longitude);
        if (!(latitude >= -80 && latitude < 84)) {
            return 0;
        }
        int integerLongitude = (int) Math.floor(Angles.angNormalize(longitude));
        if (integerLongitude == 180) {
            integerLongitude = -180;
        }
        int zone = (integerLongitude + 186) / 6;
        int band = latitudeBandIndex(latitude);
        if (band == 7 && zone == 31 && integerLongitude >= 3) {
            zone = 32;
        } else if (band == 9 && integerLongitude >= 0 && integerLongitude < 42) {
            zone = 2 * ((integerLongitude + 183) / 12) + 1;
        }
        return zone;
    }

    public static double centralMeridian(int zone) {
        validateUtmZone(zone);
        return zone * 6 - 183;
    }

    public static GridCoordinate utmForward(double latitude, double longitude) {
        int zone = standardUtmZone(latitude, longitude);
        if (zone == 0) {
            throw new ConvertToolsException(ErrorCode.OUTSIDE_UTM_DOMAIN,
                    "UTM is defined between 80°S and 84°N."
            );
        }
        return utmForward(latitude, longitude, zone);
    }

    /**
     * UTM forward projection in a requested zone; the point must be between
     * 80°S and 84°N and project onto the zone's grid (no separate limit on
     * the longitude distance to the central meridian).
     */
    public static GridCoordinate utmForward(
            double latitude,
            double longitude,
            int zone
    ) {
        return utmForward(latitude, longitude, zone, !isNegative(latitude));
    }

    /**
     * UTM forward projection in a requested zone and hemisphere. The equator
     * may be written in either hemisphere; other latitudes must match it.
     */
    public static GridCoordinate utmForward(
            double latitude,
            double longitude,
            int zone,
            boolean north
    ) {
        new CoordinatePoint(latitude, longitude);
        if (latitude < -80 - UTM_LATITUDE_SLACK
                || latitude > 84 + UTM_LATITUDE_SLACK) {
            throw new ConvertToolsException(ErrorCode.OUTSIDE_UTM_DOMAIN,
                    "UTM is defined between 80°S and 84°N."
            );
        }
        if ((north && latitude < -UTM_LATITUDE_SLACK)
                || (!north && latitude > UTM_LATITUDE_SLACK)) {
            throw new ConvertToolsException(ErrorCode.OUTSIDE_UTM_DOMAIN,
                    "Latitude is in the other UTM hemisphere."
            );
        }
        double lon0 = centralMeridian(zone);
        double[] xy = UTM.forward(lon0, latitude, longitude);
        double easting = xy[0] + UTM_FALSE_EASTING;
        double northing = xy[1] + (north ? 0 : UTM_FALSE_NORTHING);
        if (!isInsideUtmGrid(easting, northing)) {
            throw new ConvertToolsException(ErrorCode.OUTSIDE_UTM_DOMAIN,
                    "Point projects outside the UTM grid of the selected zone."
            );
        }
        return new GridCoordinate(zone, north, easting, northing);
    }

    public static CoordinatePoint utmInverse(
            int zone,
            boolean north,
            double easting,
            double northing
    ) {
        return utmInverse(zone, north, easting, northing, true);
    }

    /**
     * UTM inverse projection. With {@code latitudeLimit} false the 80°S…84°N
     * check on the result is skipped, for MGRS squares that reach beyond the
     * UTM latitude bands.
     */
    public static CoordinatePoint utmInverse(
            int zone,
            boolean north,
            double easting,
            double northing,
            boolean latitudeLimit
    ) {
        double lon0 = centralMeridian(zone);
        if (!isInsideUtmGrid(easting, northing)) {
            throw new ConvertToolsException(ErrorCode.GRID_COORDINATE_OUT_OF_RANGE,
                    "UTM easting or northing is outside the supported range."
            );
        }
        double[] point = UTM.inverse(
                lon0,
                easting - UTM_FALSE_EASTING,
                northing - (north ? 0 : UTM_FALSE_NORTHING)
        );
        if (latitudeLimit
                && (point[0] < -80 - UTM_INVERSE_SLACK
                || point[0] > 84 + UTM_INVERSE_SLACK)) {
            throw new ConvertToolsException(ErrorCode.GRID_COORDINATE_OUT_OF_RANGE,
                    "UTM grid point is outside 80°S to 84°N."
            );
        }
        return new CoordinatePoint(point[0], point[1]);
    }

    private static double polarRadius(double latitude) {
        double taup = Wgs84.conformalTangent(Angles.tand(latitude));
        double rho = Math.hypot(1, taup) + Math.abs(taup);
        return POLAR_SCALE * (taup >= 0 ? (latitude != 90 ? 1 / rho : 0) : rho);
    }

    public static GridCoordinate upsForward(double latitude, double longitude) {
        return upsForward(latitude, longitude, !isNegative(latitude));
    }

    /** UPS forward projection; the point must be within 30° of the pole. */
    public static GridCoordinate upsForward(
            double latitude,
            double longitude,
            boolean north
    ) {
        new CoordinatePoint(latitude, longitude);
        if ((north && latitude < UPS_LIMIT_LATITUDE)
                || (!north && latitude > -UPS_LIMIT_LATITUDE)) {
            throw new ConvertToolsException(ErrorCode.OUTSIDE_UPS_DOMAIN,
                    "UPS coordinates must be within 30° of the selected pole."
            );
        }
        double rho = polarRadius(north ? latitude : -latitude);
        double[] lambda = Angles.sincosd(longitude);
        return new GridCoordinate(
                0,
                north,
                UPS_FALSE_ORIGIN + rho * lambda[0],
                UPS_FALSE_ORIGIN + (north ? -rho : rho) * lambda[1]
        );
    }

    /** UPS inverse; the grid point must lie within the 60° latitude circle. */
    public static CoordinatePoint upsInverse(
            boolean north,
            double easting,
            double northing
    ) {
        if (!Double.isFinite(easting) || !Double.isFinite(northing)) {
            throw new ConvertToolsException(ErrorCode.GRID_COORDINATE_OUT_OF_RANGE,
                    "UPS easting or northing is outside the supported range."
            );
        }
        double x = easting - UPS_FALSE_ORIGIN;
        double y = northing - UPS_FALSE_ORIGIN;
        double rho = Math.hypot(x, y);
        if (!(rho <= UPS_MAXIMUM_RADIUS)) {
            throw new ConvertToolsException(ErrorCode.GRID_COORDINATE_OUT_OF_RANGE,
                    "UPS easting or northing is outside the supported range."
            );
        }
        double epsilon = Math.ulp(1.0);
        double t = rho != 0 ? rho / POLAR_SCALE : epsilon * epsilon;
        double taup = (1 / t - t) / 2;
        double tau = Wgs84.inverseConformalTangent(taup);
        double latitude = (north ? 1 : -1) * Angles.atand(tau);
        double longitude = Angles.atan2d(x, north ? -y : y);
        return new CoordinatePoint(latitude, longitude);
    }

    /** As {@link #forward(double, double)}, with an order that is named. */
    public static GridCoordinate forward(CoordinatePoint point) {
        return forward(point.latitude(), point.longitude());
    }

    public static GridCoordinate forward(double latitude, double longitude) {
        int zone = standardUtmZone(latitude, longitude);
        return zone == 0
                ? upsForward(latitude, longitude)
                : utmForward(latitude, longitude, zone);
    }

    public static CoordinatePoint inverse(
            int zone,
            boolean north,
            double easting,
            double northing
    ) {
        return inverse(zone, north, easting, northing, true);
    }

    /**
     * Inverse of {@link #forward(double, double)}. With {@code latitudeLimit}
     * false the 80°S…84°N check of the UTM inverse is skipped.
     */
    public static CoordinatePoint inverse(
            int zone,
            boolean north,
            double easting,
            double northing,
            boolean latitudeLimit
    ) {
        if (zone < 0 || zone > 60) {
            throw new ConvertToolsException(ErrorCode.INVALID_ZONE,
                    "Zone must be between 0 and 60."
            );
        }
        return zone == 0
                ? upsInverse(north, easting, northing)
                : utmInverse(zone, north, easting, northing, latitudeLimit);
    }

    /** Convergence and scale of the grid {@link #forward} gives a point. */
    public static GridFactors gridFactors(CoordinatePoint point) {
        return gridFactors(
                point, standardUtmZone(point.latitude(), point.longitude()));
    }

    /**
     * Convergence and scale in a requested UTM zone, or in UPS for zone 0. The
     * point must be one the forward projection of that zone accepts.
     */
    public static GridFactors gridFactors(CoordinatePoint point, int zone) {
        double latitude = point.latitude();
        double longitude = point.longitude();
        // The projection checks the zone and the point.
        GridCoordinate grid = zone == 0
                ? upsForward(latitude, longitude)
                : utmForward(latitude, longitude, zone);
        double[] factors = zone == 0
                ? polarFactors(latitude, longitude, grid.north())
                : UTM.factors(centralMeridian(zone), latitude, longitude);
        // + 0.0 turns -0.0 on the central meridian and the equator into 0.0.
        return new GridFactors(
                zone, grid.north(), factors[0] + 0.0, factors[1]);
    }

    /**
     * {convergence in degrees, scale} of UPS. Port of GeographicLib 2.7
     * {@code PolarStereographic::Forward} ({@code src/PolarStereographic.cpp};
     * MIT/X11 licence, Copyright (c) Charles Karney 2008-2022).
     */
    private static double[] polarFactors(
            double latitude,
            double longitude,
            boolean north
    ) {
        double lat = north ? latitude : -latitude;
        double tau = Angles.tand(lat);
        double scale = lat != 90
                ? polarRadius(lat) / Wgs84.SEMI_MAJOR_AXIS * Math.hypot(1, tau)
                        * Math.sqrt(1 - Wgs84.ECCENTRICITY_SQUARED
                                + Wgs84.ECCENTRICITY_SQUARED / (1 + tau * tau))
                : Wgs84.UPS_SCALE;
        return new double[]{
                Angles.angNormalize(north ? longitude : -longitude),
                scale
        };
    }

    private static void validateUtmZone(int zone) {
        if (zone < 1 || zone > 60) {
            throw new ConvertToolsException(ErrorCode.INVALID_ZONE,
                    "UTM zone must be an integer from 1 to 60."
            );
        }
    }
}
