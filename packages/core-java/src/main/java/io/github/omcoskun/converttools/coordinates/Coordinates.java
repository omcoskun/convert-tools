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

import java.util.Collections;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.IntStream;

public final class Coordinates {
    private static final int DD_DIGITS = 10;
    private static final int DMS_SECOND_DIGITS = 5;
    private static final int DDM_MINUTE_DIGITS = 7;
    private static final int GRID_METRE_DIGITS = 3;
    private static final double GARS_CELL_DEGREES = 1.0 / 12;
    private static final int GEOREF_PRECISION = 4;
    private static final String LATITUDE_BANDS = "CDEFGHJKLMNPQRSTUVWX";
    // About 1.1 m: a coordinate written in whole metres can fall just outside
    // the band it was taken from. The limits of UTM itself, 80°S and 84°N, stay.
    private static final double BAND_TOLERANCE_DEGREES = 1e-5;
    // Northings of latitude band S, 32°N to 40°N, lie between these at every
    // easting UTM accepts (about 3,540,435 m to 4,444,213 m).
    private static final double BAND_S_MIN_NORTHING = 3500000;
    private static final double BAND_S_MAX_NORTHING = 4500000;
    private static final Pattern ZONE = Pattern.compile("\\d{1,2}");
    private static final Pattern UTM_HEAD = Pattern.compile("(\\d+|UPS)([A-Z]*)");
    private static final Pattern LETTERS = Pattern.compile("[A-Z]+");
    // Three slips in a UTM text that would still be read as numbers, of a point
    // far away: a comma or dot in front of a number (it was meant to separate
    // the two), a comma that joins easting and northing, and an easting below
    // 1 km, which is the first group of "304 024" or the thousands dot of
    // "304.024". No real UTM or UPS easting is that small; with the labels E and
    // N it is taken as written.
    private static final Pattern MISPLACED_COMMA = Pattern.compile("^[+-]?[.,]|,\\d{6}");
    private static final Pattern SHORT_EASTING = Pattern.compile("[+-]?\\d{1,3}(?:[.,]\\d*)?");
    // By MGRS precision, 0 to 5.
    private static final List<Map<CoordinateFormat, CoordinateResolution>>
            RESOLUTIONS = IntStream.rangeClosed(0, 5)
                    .mapToObj(Coordinates::resolution)
                    .toList();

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

    private static boolean isInBand(double latitude, char letter) {
        double south = -80 + 8 * LATITUDE_BANDS.indexOf(letter);
        double north = letter == 'X' ? 84 : south + 8;
        return latitude >= south - BAND_TOLERANCE_DEGREES
                && latitude <= north + BAND_TOLERANCE_DEGREES;
    }

    /** Whether the southern grid coordinate is also a point of latitude band S. */
    private static boolean fitsBandS(GridCoordinate grid) {
        return grid.zone() != 0
                && grid.northing() > BAND_S_MIN_NORTHING
                && grid.northing() < BAND_S_MAX_NORTHING
                && isInBand(UtmUps.inverse(grid.zone(), true, grid.easting(), grid.northing()).latitude(), 'S');
    }

    /**
     * UTM or UPS coordinates with a hemisphere. Write it as a word: the letter
     * S is also latitude band S, where southern Turkey lies.
     * "36S 304024 4085894" copied from a map is 37° north and must go to
     * {@link #fromUtmBand}; read as south it would be a point 10,000 km away.
     * So "S" is refused where the same numbers fit band S too (southern points
     * from about 50° to 58°), and is south elsewhere. An easting such as
     * "500,000" is refused, because the comma can be a decimal or a thousands
     * separator.
     *
     * @param zoneValue 0 (UPS) to 60
     * @param hemisphereValue "north" or "south"; "N" and "S" for short
     * @param eastingValue metres
     * @param northingValue metres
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
        boolean north = "N".equals(hemisphere) || "NORTH".equals(hemisphere);
        if (!north && !"S".equals(hemisphere) && !"SOUTH".equals(hemisphere)) {
            throw new ConvertToolsException(ErrorCode.INVALID_HEMISPHERE,
                    "Hemisphere must be north, south, N or S. Use fromUtmBand "
                            + "for a latitude band letter."
            );
        }
        CoordinateSource source = gridPoint(zone, north, eastingValue, northingValue);
        if ("S".equals(hemisphere) && fitsBandS(source.sourceGrid())) {
            throw new ConvertToolsException(ErrorCode.AMBIGUOUS_HEMISPHERE,
                    "S can be south or latitude band S here. Write \"south\", "
                            + "or use fromUtmBand for the band."
            );
        }
        return source;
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
                    "Latitude band must be a letter from C to X without I and O. "
                            + "Use fromUtmUps for north or south."
            );
        }
        CoordinateSource source = gridPoint(
                zone,
                band >= LATITUDE_BANDS.length() / 2,
                eastingValue,
                northingValue
        );
        if (!isInBand(source.point().latitude(), letter.charAt(0))) {
            throw new ConvertToolsException(ErrorCode.INVALID_BAND,
                    "The point is not in latitude band " + letter + "."
            );
        }
        return source;
    }

    /**
     * UTM or UPS coordinates in one text: zone, hemisphere, easting, northing,
     * as in "36N 304024 4085894", "21south 400357 4257699" and
     * "UPS N 2000000 1500000", or as {@link #results} writes them in
     * {@code utmUps()}. The metres can carry the labels E and N, or mE and mN,
     * both or neither. A text whose comma or spaces leave open where a number
     * ends is refused.
     *
     * <p>The letter can also be a latitude band, as on maps:
     * "35T 666000 4540000" is read by {@link #fromUtmBand}. N is north and S is
     * south as in {@link #fromUtmUps}, so "36S 304024 4085894" is refused: it
     * can be south or band S. Ask which one is meant, then write "36south …" or
     * call {@code fromUtmBand}.
     */
    public static CoordinateSource fromUtmText(String value) {
        List<String> fields = TextInput.fields(value);
        Matcher head = UTM_HEAD.matcher(TextInput.upperAscii(fields.get(0)));
        boolean valid = head.matches();
        int used = 1;
        String letters = valid ? head.group(2) : "";
        if (letters.isEmpty() && fields.size() > 1) {
            letters = TextInput.upperAscii(fields.get(1));
            used = 2;
        }
        String[] metres = metreFields(fields.subList(used, fields.size()));
        if (!valid || !LETTERS.matcher(letters).matches() || metres == null) {
            throw new ConvertToolsException(ErrorCode.INVALID_UTM,
                    "UTM text must be zone, hemisphere, easting and northing: "
                            + "\"36N 500000 4420370\", or \"UPS N 2000000 2000000\"."
            );
        }
        String zone = head.group(1);
        if (zone.equals("UPS")) {
            return fromUtmUps("0", letters, metres[0], metres[1]);
        }
        boolean isBand = letters.length() == 1 && !"NS".contains(letters)
                && LATITUDE_BANDS.contains(letters);
        return isBand
                ? fromUtmBand(zone, letters, metres[0], metres[1])
                : fromUtmUps(zone, letters, metres[0], metres[1]);
    }

    /** The easting and northing texts of what follows zone and letter, or null. */
    private static String[] metreFields(List<String> fields) {
        String[] metres = fields.toArray(new String[0]);
        if (metres.length == 4 || metres.length == 6) {
            // 304024 E  4085894 N, or 304024 m E  4085894 m N
            int half = metres.length / 2;
            String eastingLabel = String.join("", fields.subList(1, half));
            String northingLabel = String.join("", fields.subList(half + 1, metres.length));
            if (!"".equals(withoutLabel(eastingLabel, "E"))
                    || !"".equals(withoutLabel(northingLabel, "N"))) {
                return null;
            }
            metres = new String[] {metres[0], metres[half]};
        } else if (metres.length == 2) {
            String easting = withoutLabel(metres[0], "E");
            String northing = withoutLabel(metres[1], "N");
            if (easting != null && northing != null) {
                metres = new String[] {easting, northing};
            } else if (easting != null || northing != null
                    || SHORT_EASTING.matcher(metres[0]).matches()) {
                return null;
            }
        } else {
            return null;
        }
        return MISPLACED_COMMA.matcher(metres[0]).find()
                || MISPLACED_COMMA.matcher(metres[1]).find() ? null : metres;
    }

    /** The field without its axis label ("304024mE", "304024E"), or null if it has none. */
    private static String withoutLabel(String field, String letter) {
        String text = TextInput.upperAscii(field);
        if (!text.endsWith(letter)) {
            return null;
        }
        return field.substring(0, field.length() - (text.endsWith("M" + letter) ? 2 : 1));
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
        GridCoordinate grid = Mgrs.gridOf(source);
        // The centre of a coarse square can lie beyond 80°S or 84°N, where UTM
        // ends: write its UPS coordinates, which fromUtmUps reads back.
        boolean beyondUtm = grid.zone() != 0
                && !(point.latitude() >= -80 && point.latitude() < 84);
        GridCoordinate written = beyondUtm
                ? UtmUps.forward(point.latitude(), point.longitude())
                : grid;
        // "21S" would also be latitude band S, 10,000 km away; no band is
        // called N that is not north, and UPS has no bands with these letters.
        String gridPrefix = written.zone() == 0
                ? "UPS " + (written.north() ? "N" : "S")
                : written.zone() + (written.north() ? "N" : "south");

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
                RESOLUTIONS.get(mgrsPrecision),
                source.kind(),
                source.cellMetres(),
                source.cellDegrees()
        );
    }

    /** What the texts of a result resolve; only that of MGRS varies. */
    private static Map<CoordinateFormat, CoordinateResolution> resolution(
            int mgrsPrecision
    ) {
        Map<CoordinateFormat, CoordinateResolution> result =
                new EnumMap<>(CoordinateFormat.class);
        result.put(CoordinateFormat.DD, CoordinateResolution.angularRounding(
                Math.pow(10, -DD_DIGITS)));
        result.put(CoordinateFormat.DMS, CoordinateResolution.angularRounding(
                Math.pow(10, -DMS_SECOND_DIGITS) / 3600));
        result.put(CoordinateFormat.DDM, CoordinateResolution.angularRounding(
                Math.pow(10, -DDM_MINUTE_DIGITS) / 60));
        result.put(CoordinateFormat.MGRS, CoordinateResolution.gridCell(
                Math.pow(10, 5 - mgrsPrecision)));
        result.put(CoordinateFormat.UTM_UPS, CoordinateResolution.gridRounding(
                Math.pow(10, -GRID_METRE_DIGITS)));
        result.put(CoordinateFormat.GARS, CoordinateResolution.angularCell(
                GARS_CELL_DEGREES));
        result.put(CoordinateFormat.GEOREF, CoordinateResolution.angularCell(
                Math.pow(10, 2 - GEOREF_PRECISION) / 60));
        return Collections.unmodifiableMap(result);
    }

    private static void validateMgrsPrecision(int precision) {
        if (precision < 0 || precision > 5) {
            throw new ConvertToolsException(ErrorCode.INVALID_PRECISION,
                    "MGRS precision must be between 0 and 5."
            );
        }
    }
}
