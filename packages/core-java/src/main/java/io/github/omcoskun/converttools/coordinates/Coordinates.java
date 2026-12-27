package io.github.omcoskun.converttools.coordinates;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import io.github.omcoskun.converttools.TextInput;
import io.github.omcoskun.converttools.coordinates.core.CoordinateMath;
import io.github.omcoskun.converttools.coordinates.format.CoordinateAxis;
import io.github.omcoskun.converttools.coordinates.format.DmsFormat;
import io.github.omcoskun.converttools.coordinates.format.NmeaFormat;
import io.github.omcoskun.converttools.coordinates.grid.Gars;
import io.github.omcoskun.converttools.coordinates.grid.Georef;
import io.github.omcoskun.converttools.coordinates.grid.Mgrs;
import io.github.omcoskun.converttools.coordinates.model.AngularCell;
import io.github.omcoskun.converttools.coordinates.model.CoordinateFormat;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;
import io.github.omcoskun.converttools.coordinates.model.CoordinateResolution;
import io.github.omcoskun.converttools.coordinates.model.CoordinateResult;
import io.github.omcoskun.converttools.coordinates.model.CoordinateSource;
import io.github.omcoskun.converttools.coordinates.model.GridCell;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.UtmUps;
import io.github.omcoskun.converttools.geodesy.GeoPoint;

import java.util.EnumMap;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Pattern;

public final class Coordinates {
    private static final int DD_DIGITS = 10;
    private static final int DMS_SECOND_DIGITS = 5;
    private static final int DDM_MINUTE_DIGITS = 7;
    private static final int GRID_METRE_DIGITS = 3;
    private static final double GARS_CELL_DEGREES = 1.0 / 12;
    private static final int GEOREF_PRECISION = 4;
    // A grid point taken through latitude and longitude comes back within a
    // few nanometres; 1 µm is the resolution GeographicLib's MGRS works at.
    private static final double SOURCE_GRID_TOLERANCE_METRES = 1e-6;
    private static final double UTM_FALSE_NORTHING = 10000000;
    private static final String LATITUDE_BANDS = "CDEFGHJKLMNPQRSTUVWX";
    // About 1.1 m: a coordinate written in whole metres can fall just outside
    // the band it was taken from. The limits of UTM itself, 80°S and 84°N, stay.
    private static final double BAND_TOLERANCE_DEGREES = 1e-5;
    private static final Pattern ZONE = Pattern.compile("\\d{1,2}");

    private Coordinates() {
    }

    public static CoordinateSource fromDecimalDegrees(
            String latitude,
            String longitude
    ) {
        return CoordinateSource.point(
                new CoordinatePoint(
                        CoordinateMath.parseNumber(latitude, "Latitude"),
                        CoordinateMath.parseNumber(longitude, "Longitude")
                )
        );
    }

    public static CoordinateSource fromDecimalDegrees(
            double latitude,
            double longitude
    ) {
        return CoordinateSource.point(
                new CoordinatePoint(latitude, longitude)
        );
    }

    public static CoordinateSource fromDms(
            String latitude,
            String longitude
    ) {
        return CoordinateSource.point(
                DmsFormat.parsePair(latitude, longitude)
        );
    }

    public static CoordinateSource fromDdm(
            String latitude,
            String longitude
    ) {
        return CoordinateSource.point(
                DmsFormat.parsePair(latitude, longitude)
        );
    }

    public static CoordinateSource fromNmea(
            String latitude,
            String longitude
    ) {
        return CoordinateSource.point(
                NmeaFormat.parsePair(latitude, longitude)
        );
    }

    /**
     * Decodes MGRS to the centre of its square. The square's grid coordinates
     * go along as the source grid, so {@link #results} writes the same digits
     * and zone again at any precision.
     */
    public static CoordinateSource fromMgrs(String value) {
        GridCell decoded = Mgrs.decode(value, true);
        return CoordinateSource.gridCell(
                decoded.point(),
                decoded.cellMetres(),
                new GridCoordinate(
                        decoded.zone(),
                        decoded.north(),
                        decoded.easting(),
                        decoded.northing()
                )
        );
    }

    /**
     * UTM or UPS coordinates with a hemisphere letter. S is south, not
     * latitude band S: Turkey is in bands S and T, so "36S 500000 4420370"
     * copied from a map means the band there and must go to
     * {@link #fromUtmBand}. An easting such as "500,000" is refused, because
     * the comma can be a decimal or a thousands separator.
     */
    public static CoordinateSource fromUtmUps(
            String zoneValue,
            String hemisphereValue,
            String eastingValue,
            String northingValue
    ) {
        int zone = parseZone(zoneValue, 0);
        String hemisphere = TextInput.upperAscii(
                TextInput.strip(hemisphereValue)
        );
        if (!"N".equals(hemisphere) && !"S".equals(hemisphere)) {
            throw new ConvertToolsException(ErrorCode.INVALID_HEMISPHERE,
                    "Hemisphere must be N or S. Use fromUtmBand for a "
                            + "latitude band letter."
            );
        }
        return gridPoint(
                zone,
                "N".equals(hemisphere),
                eastingValue,
                northingValue
        );
    }

    /**
     * UTM coordinates with a latitude band letter, as printed on maps and by
     * GPS receivers: "36S 500000 4420370" is 39.93° north. The band gives the
     * hemisphere, and the point must lie in it (within about a metre), so a
     * mistyped letter or northing is refused instead of moving the point.
     *
     * @param zoneValue 1 to 60
     * @param bandValue C to X without I and O
     * @param eastingValue metres
     * @param northingValue metres
     */
    public static CoordinateSource fromUtmBand(
            String zoneValue,
            String bandValue,
            String eastingValue,
            String northingValue
    ) {
        int zone = parseZone(zoneValue, 1);
        String letter = TextInput.upperAscii(TextInput.strip(bandValue));
        int band = letter.length() == 1 ? LATITUDE_BANDS.indexOf(letter) : -1;
        if (band < 0) {
            throw new ConvertToolsException(ErrorCode.INVALID_BAND,
                    "Latitude band must be a letter from C to X without I and O."
            );
        }
        CoordinateSource source = gridPoint(
                zone,
                band >= LATITUDE_BANDS.length() / 2,
                eastingValue,
                northingValue
        );
        double south = -80 + 8 * band;
        double north = "X".equals(letter) ? 84 : south + 8;
        double latitude = source.point().latitude();
        if (latitude < south - BAND_TOLERANCE_DEGREES
                || latitude > north + BAND_TOLERANCE_DEGREES) {
            throw new ConvertToolsException(ErrorCode.INVALID_BAND,
                    "The point is not in latitude band " + letter + "."
            );
        }
        return source;
    }

    private static int parseZone(String value, int minimum) {
        String source = TextInput.strip(value);
        int zone = ZONE.matcher(source).matches() ? Integer.parseInt(source) : -1;
        if (zone < minimum || zone > 60) {
            throw new ConvertToolsException(ErrorCode.INVALID_ZONE,
                    "Zone must be an integer from " + minimum + " to 60."
            );
        }
        return zone;
    }

    private static CoordinateSource gridPoint(
            int zone,
            boolean north,
            String eastingValue,
            String northingValue
    ) {
        double easting = CoordinateMath.parseMetres(eastingValue, "Easting");
        double northing =
                CoordinateMath.parseMetres(northingValue, "Northing");
        return CoordinateSource.gridPoint(
                UtmUps.inverse(zone, north, easting, northing),
                new GridCoordinate(zone, north, easting, northing)
        );
    }

    public static CoordinateSource fromGars(String value) {
        AngularCell decoded = Gars.decode(value);
        return CoordinateSource.area(
                decoded.center(),
                decoded.cellDegrees()
        );
    }

    public static CoordinateSource fromGeoref(String value) {
        AngularCell decoded = Georef.decode(value);
        return CoordinateSource.angularCell(
                decoded.center(),
                decoded.cellDegrees()
        );
    }

    public static GeoPoint toGeoPoint(CoordinateSource source) {
        Objects.requireNonNull(source, "source");
        return toGeoPoint(source.point());
    }

    public static GeoPoint toGeoPoint(CoordinatePoint point) {
        Objects.requireNonNull(point, "point");
        return new GeoPoint(point.latitude(), point.longitude());
    }

    public static CoordinatePoint fromGeoPoint(GeoPoint point) {
        Objects.requireNonNull(point, "point");
        return new CoordinatePoint(point.latitude(), point.longitude());
    }

    public static CoordinateResult results(
            CoordinatePoint point,
            int mgrsPrecision
    ) {
        return results(CoordinateSource.point(point), mgrsPrecision);
    }

    public static CoordinateResult results(
            CoordinateSource source,
            int mgrsPrecision
    ) {
        validateMgrsPrecision(mgrsPrecision);
        CoordinatePoint point = source.point();
        GridCoordinate grid = gridOf(source);
        // The centre of a coarse square can lie beyond 80°S or 84°N, where UTM
        // ends: write its UPS coordinates, which fromUtmUps reads back.
        boolean beyondUtm = grid.zone() != 0
                && !(point.latitude() >= -80 && point.latitude() < 84);
        GridCoordinate written = beyondUtm
                ? UtmUps.forward(point.latitude(), point.longitude())
                : grid;
        String gridPrefix = written.zone() == 0
                ? "UPS " + (written.north() ? "N" : "S")
                : written.zone() + (written.north() ? "N" : "S");

        double ddStepDegrees = Math.pow(10, -DD_DIGITS);
        double dmsStepDegrees =
                Math.pow(10, -DMS_SECOND_DIGITS) / 3600;
        double ddmStepDegrees =
                Math.pow(10, -DDM_MINUTE_DIGITS) / 60;
        double mgrsCellMetres = Math.pow(10, 5 - mgrsPrecision);
        double gridStepMetres = Math.pow(10, -GRID_METRE_DIGITS);
        double georefCellDegrees =
                Math.pow(10, 2 - GEOREF_PRECISION) / 60;

        Map<CoordinateFormat, CoordinateResolution> resolution =
                new EnumMap<>(CoordinateFormat.class);
        resolution.put(
                CoordinateFormat.DD,
                CoordinateResolution.angularRounding(ddStepDegrees)
        );
        resolution.put(
                CoordinateFormat.DMS,
                CoordinateResolution.angularRounding(dmsStepDegrees)
        );
        resolution.put(
                CoordinateFormat.DDM,
                CoordinateResolution.angularRounding(ddmStepDegrees)
        );
        resolution.put(
                CoordinateFormat.MGRS,
                CoordinateResolution.gridCell(mgrsCellMetres)
        );
        resolution.put(
                CoordinateFormat.UTM_UPS,
                CoordinateResolution.gridRounding(gridStepMetres)
        );
        resolution.put(
                CoordinateFormat.GARS,
                CoordinateResolution.angularCell(GARS_CELL_DEGREES)
        );
        resolution.put(
                CoordinateFormat.GEOREF,
                CoordinateResolution.angularCell(georefCellDegrees)
        );

        return new CoordinateResult(
                point,
                CoordinateMath.fixed(point.latitude(), DD_DIGITS)
                        + ", "
                        + CoordinateMath.fixed(
                                point.longitude(),
                                DD_DIGITS
                        ),
                DmsFormat.formatDms(
                        point.latitude(),
                        CoordinateAxis.LATITUDE,
                        DMS_SECOND_DIGITS
                )
                        + "  "
                        + DmsFormat.formatDms(
                                point.longitude(),
                                CoordinateAxis.LONGITUDE,
                                DMS_SECOND_DIGITS
                        ),
                DmsFormat.formatDdm(
                        point.latitude(),
                        CoordinateAxis.LATITUDE,
                        DDM_MINUTE_DIGITS
                )
                        + "  "
                        + DmsFormat.formatDdm(
                                point.longitude(),
                                CoordinateAxis.LONGITUDE,
                                DDM_MINUTE_DIGITS
                        ),
                Mgrs.format(
                        Mgrs.encode(grid, point.latitude(), mgrsPrecision)
                ),
                gridPrefix
                        + "  "
                        + CoordinateMath.fixed(
                                written.easting(),
                                GRID_METRE_DIGITS
                        )
                        + " E  "
                        + CoordinateMath.fixed(
                                written.northing(),
                                GRID_METRE_DIGITS
                        )
                        + " N",
                Gars.encode(point),
                Georef.encode(point, GEOREF_PRECISION),
                resolution,
                source.kind(),
                source.cellMetres(),
                source.cellDegrees()
        );
    }

    // Northing counted from the equator, so that the equator is the same line
    // as 0 m north and as 10 000 000 m south.
    private static double signedNorthing(GridCoordinate grid) {
        return grid.zone() != 0 && !grid.north()
                ? grid.northing() - UTM_FALSE_NORTHING
                : grid.northing();
    }

    /**
     * The UTM/UPS coordinates of a point. Those it was entered with are used
     * as they are, so whole metres stay whole instead of coming back a few
     * nanometres short and losing an MGRS digit. The centre of an MGRS square
     * keeps the zone of the code, even where the centre lies in the
     * neighbouring zone (as GeoConvert does); entered UTM/UPS coordinates are
     * kept when they are the point's coordinates in its standard zone.
     */
    private static GridCoordinate gridOf(CoordinateSource source) {
        CoordinatePoint point = source.point();
        GridCoordinate entered = source.sourceGrid();
        if (entered == null) {
            return UtmUps.forward(point.latitude(), point.longitude());
        }
        if (source.kind() == CoordinateSource.Kind.CELL) {
            CoordinatePoint centre = UtmUps.inverse(
                    entered.zone(),
                    entered.north(),
                    entered.easting(),
                    entered.northing(),
                    false
            );
            if (centre.latitude() == point.latitude()
                    && centre.longitude() == point.longitude()) {
                return entered;
            }
        }
        GridCoordinate projected =
                UtmUps.forward(point.latitude(), point.longitude());
        return entered.zone() == projected.zone()
                && (entered.zone() != 0 || entered.north() == projected.north())
                && Math.abs(entered.easting() - projected.easting())
                        <= SOURCE_GRID_TOLERANCE_METRES
                && Math.abs(signedNorthing(entered) - signedNorthing(projected))
                        <= SOURCE_GRID_TOLERANCE_METRES
                ? entered
                : projected;
    }

    private static void validateMgrsPrecision(int precision) {
        if (precision < 0 || precision > 5) {
            throw new ConvertToolsException(ErrorCode.INVALID_PRECISION,
                    "MGRS precision must be between 0 and 5."
            );
        }
    }
}
