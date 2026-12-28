package io.github.omcoskun.converttools.coordinates.grid;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import io.github.omcoskun.converttools.TextInput;
import io.github.omcoskun.converttools.coordinates.core.DecimalText;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;
import io.github.omcoskun.converttools.coordinates.model.CoordinateSource;
import io.github.omcoskun.converttools.coordinates.model.GridCell;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.UtmUps;

/**
 * Military Grid Reference System (NGA.SIG.0012).
 *
 * <p>Lettering, truncation and the band/row consistency rules follow
 * GeographicLib's MGRS class (Karney), the reference used for the contract
 * vectors: grid coordinates are first floored to whole micrometres and the
 * digits are then truncated, the zone is always written with two digits, and
 * a 100 km square is accepted only if it can lie in the stated latitude band.
 * Same algorithm as the JavaScript core's {@code grids/mgrs.js}.
 */
public final class Mgrs {
    private static final long TILE = 100000;
    private static final double MICROMETRES_PER_METRE = 1e6;
    private static final long TILE_MICROMETRES = 100000L * 1000000L; // 1e11
    private static final int MAX_DIGITS = 11; // 1 µm internal resolution
    private static final double ANGLE_EPSILON = Math.scalb(1.0, -46);
    // GeographicLib MGRS::CheckCoords: a coordinate on the excluded upper end
    // (max easting, or max south northing) is shifted down by 2^-(53-25) m.
    private static final double BOUNDARY_EPSILON = Math.scalb(1.0, -28);
    // A grid point taken through latitude and longitude comes back within a
    // few nanometres; 1 µm is the resolution GeographicLib's MGRS works at.
    private static final double SOURCE_GRID_TOLERANCE_METRES = 1e-6;

    private static final String LATITUDE_BANDS = "CDEFGHJKLMNPQRSTUVWX";
    private static final String[] UTM_COLUMNS = {
            "ABCDEFGH",
            "JKLMNPQR",
            "STUVWXYZ"
    };
    private static final String UTM_ROWS = "ABCDEFGHJKLMNPQRSTUV";
    private static final String UPS_BANDS = "ABYZ";
    private static final String[] UPS_COLUMNS = {
            "JKLPQRSTUXYZ",
            "ABCFGHJKLPQR",
            "RSTUXYZ",
            "ABCFGHJ"
    };
    private static final String LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    private static final String[] UPS_ROWS = {
            LETTERS,
            "ABCDEFGHJKLMNP"
    };

    private static final int MIN_UTM_COLUMN = 1;
    private static final int MAX_UTM_SOUTH_ROW = 100;
    private static final int UTM_ROW_PERIOD = 20;
    private static final int UTM_EVEN_ROW_SHIFT = 5;
    private static final int MIN_UPS_SOUTH_INDEX = 8;
    private static final int MIN_UPS_NORTH_INDEX = 13;
    private static final int UPS_EASTING_INDEX = 20;
    // GeographicLib MGRS::CheckCoords limits in 100 km tiles, indexed by
    // (utmp ? 2 : 0) + (northp ? 1 : 0): UPS S, UPS N, UTM S, UTM N.
    private static final int[] MGRS_MIN_EASTING = {8, 13, 1, 1};
    private static final int[] MGRS_MAX_EASTING = {32, 27, 9, 9};
    private static final int[] MGRS_MIN_NORTHING = {8, 13, 10, -90};
    private static final int[] MGRS_MAX_NORTHING = {32, 27, 195, 95};

    private Mgrs() {
    }

    /**
     * True row index in [-90, 95) for a band (-10…9), column (0…7) and
     * periodic row (0…19), or MAX_UTM_SOUTH_ROW when the square cannot lie in
     * the band. Port of GeographicLib MGRS::UTMRow.
     */
    private static int utmRow(int band, int column, int periodicRow) {
        double centre = 100.0 * (8 * band + 4) / 90;
        int north = band >= 0 ? 1 : 0;
        int minimumRow = band > -10
                ? (int) Math.floor(centre - 4.3 - 0.1 * north)
                : -90;
        int maximumRow = band < 9
                ? (int) Math.floor(centre + 4.4 - 0.1 * north)
                : 94;
        int baseRow = (minimumRow + maximumRow) / 2 - UTM_ROW_PERIOD / 2;
        int row = (periodicRow - baseRow + MAX_UTM_SOUTH_ROW) % UTM_ROW_PERIOD
                + baseRow;
        if (!(row >= minimumRow && row <= maximumRow)) {
            // Northings 71e5 and 80e5 cross band boundaries inside particular
            // columns; these rows are valid only there.
            int foldedBand = band >= 0 ? band : -band - 1;
            int foldedRow = row >= 0 ? row : -row - 1;
            int foldedColumn = column < 4 ? column : -column + 7;
            if (!((foldedRow == 70 && foldedBand == 8 && foldedColumn >= 2)
                    || (foldedRow == 71 && foldedBand == 7 && foldedColumn <= 2)
                    || (foldedRow == 79 && foldedBand == 9 && foldedColumn >= 1)
                    || (foldedRow == 80 && foldedBand == 8 && foldedColumn <= 1))) {
                row = MAX_UTM_SOUTH_ROW;
            }
        }
        return row;
    }

    public static String encode(CoordinatePoint point) {
        return encode(point.latitude(), point.longitude(), 5);
    }

    public static String encode(CoordinatePoint point, int precision) {
        return encode(point.latitude(), point.longitude(), precision);
    }

    /**
     * Encodes the result of {@code Coordinates.fromMgrs}, {@code fromUtmUps}
     * and the other {@code from} calls: the code {@code Coordinates.results}
     * gives, without its spaces. The grid coordinates the source was entered
     * with are used, so no digit is lost; {@code encode(source.point(),
     * precision)} can give a square 1 m away.
     */
    public static String encode(CoordinateSource source, int precision) {
        validatePrecision(precision);
        return encode(gridOf(source), source.point().latitude(), precision);
    }

    /**
     * The UTM/UPS coordinates of a point, for use inside the library. Those it
     * was entered with are used as they are, so whole metres stay whole
     * instead of coming back a few nanometres short and losing an MGRS digit.
     * The centre of an MGRS square keeps the zone of the code, even where the
     * centre lies in the neighbouring zone (as GeoConvert does); entered
     * UTM/UPS coordinates are kept when they are the point's coordinates in
     * its standard zone.
     */
    public static GridCoordinate gridOf(CoordinateSource source) {
        CoordinatePoint point = source.point();
        GridCoordinate entered = source.sourceGrid();
        if (entered == null) {
            return UtmUps.forward(point);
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
        GridCoordinate projected = UtmUps.forward(point);
        return entered.zone() == projected.zone()
                && (entered.zone() != 0 || entered.north() == projected.north())
                && Math.abs(entered.easting() - projected.easting())
                        <= SOURCE_GRID_TOLERANCE_METRES
                && Math.abs(signedNorthing(entered) - signedNorthing(projected))
                        <= SOURCE_GRID_TOLERANCE_METRES
                ? entered
                : projected;
    }

    // Northing counted from the equator, so that the equator is the same line
    // as 0 m north and as 10 000 000 m south.
    private static double signedNorthing(GridCoordinate grid) {
        return grid.zone() != 0 && !grid.north()
                ? grid.northing() - MAX_UTM_SOUTH_ROW * TILE
                : grid.northing();
    }

    /**
     * Port of GeographicLib MGRS::CheckCoords. A coordinate on the excluded
     * upper end of its own grid (UTM N/S, UPS N/S) is shifted down by 2^-28
     * m; the UTM equator keeps the S hemisphere with the same shift. Any
     * other out-of-range coordinate is refused. Returns the possibly
     * corrected hemisphere and coordinates.
     */
    private static GridCoordinate checkCoords(GridCoordinate grid) {
        boolean utm = grid.zone() != 0;
        boolean north = grid.north();
        double easting = grid.easting();
        double northing = grid.northing();
        int ind = (utm ? 2 : 0) + (north ? 1 : 0);
        int ix = (int) Math.floor(easting / TILE);
        int iy = (int) Math.floor(northing / TILE);
        if (!(ix >= MGRS_MIN_EASTING[ind] && ix < MGRS_MAX_EASTING[ind])) {
            if (ix == MGRS_MAX_EASTING[ind]
                    && easting == MGRS_MAX_EASTING[ind] * TILE) {
                easting -= BOUNDARY_EPSILON;
            } else {
                throw new ConvertToolsException(ErrorCode.OUTSIDE_MGRS_DOMAIN,
                        "Easting is outside the MGRS range for its hemisphere."
                );
            }
        }
        if (!(iy >= MGRS_MIN_NORTHING[ind] && iy < MGRS_MAX_NORTHING[ind])) {
            if (iy == MGRS_MAX_NORTHING[ind]
                    && northing == MGRS_MAX_NORTHING[ind] * TILE) {
                northing -= BOUNDARY_EPSILON;
            } else {
                throw new ConvertToolsException(ErrorCode.OUTSIDE_MGRS_DOMAIN,
                        "Northing is outside the MGRS range for its hemisphere."
                );
            }
        }
        if (utm) {
            if (north && iy < 0) {
                north = false;
                northing += MAX_UTM_SOUTH_ROW * TILE;
            } else if (!north && iy >= MAX_UTM_SOUTH_ROW) {
                if (northing == MAX_UTM_SOUTH_ROW * TILE) {
                    northing -= BOUNDARY_EPSILON;
                } else {
                    north = true;
                    northing -= MAX_UTM_SOUTH_ROW * TILE;
                }
            }
        }
        return new GridCoordinate(grid.zone(), north, easting, northing);
    }

    /**
     * Encodes a WGS 84 point as MGRS. Digits are truncated, never rounded, so
     * the code names the square that contains the point; the zone always has
     * two digits.
     */
    public static String encode(
            double latitude,
            double longitude,
            int precision
    ) {
        validatePrecision(precision);
        return encode(UtmUps.forward(latitude, longitude), latitude, precision);
    }

    /**
     * Encodes UTM or UPS coordinates as MGRS without a detour through
     * latitude and longitude, so the digits are those of the easting and
     * northing given: 491359 m is written 91359, where the detour can come
     * back a few nanometres short and truncate to 91358. The zone is kept as
     * given, and MGRS's own limits apply instead of the 80°S…84°N limit of
     * the UTM inverse (as in GeographicLib's MGRS::Forward with grid
     * coordinates).
     */
    public static String encode(GridCoordinate grid, int precision) {
        validatePrecision(precision);
        CoordinatePoint point = UtmUps.inverse(
                grid.zone(),
                grid.north(),
                grid.easting(),
                grid.northing(),
                false
        );
        return encode(grid, point.latitude(), precision);
    }

    /**
     * Port of GeographicLib MGRS::Forward(zone, northp, x, y, lat, prec): the
     * letters and digits of grid coordinates whose latitude is already known.
     * The latitude only selects the band letter.
     */
    public static String encode(
            GridCoordinate grid,
            double latitude,
            int precision
    ) {
        validatePrecision(precision);
        if (!(latitude >= -90 && latitude <= 90)) {
            throw new ConvertToolsException(ErrorCode.LATITUDE_OUT_OF_RANGE,
                    "Latitude must be between -90 and 90."
            );
        }
        GridCoordinate checked = checkCoords(grid);
        boolean north = checked.north();
        double easting = checked.easting();
        double northing = checked.northing();
        long x = (long) Math.floor(easting * MICROMETRES_PER_METRE);
        long y = (long) Math.floor(northing * MICROMETRES_PER_METRE);
        int column = (int) Math.floorDiv(x, TILE_MICROMETRES);
        int row = (int) Math.floorDiv(y, TILE_MICROMETRES);
        StringBuilder code = new StringBuilder();
        if (grid.zone() != 0) {
            int band = Math.abs(latitude) < ANGLE_EPSILON
                    ? (north ? 0 : -1)
                    : UtmUps.latitudeBandIndex(latitude);
            int columnIndex = column - MIN_UTM_COLUMN;
            int trueRow = utmRow(band, columnIndex, row % UTM_ROW_PERIOD);
            if (trueRow != row - (north ? 0 : MAX_UTM_SOUTH_ROW)) {
                throw new ConvertToolsException(ErrorCode.OUTSIDE_MGRS_DOMAIN,
                        "Latitude is inconsistent with the UTM coordinates."
                );
            }
            int zoneIndex = grid.zone() - 1;
            DecimalText.appendPadded(code, grid.zone(), 2)
                    .append(LATITUDE_BANDS.charAt(band + 10))
                    .append(UTM_COLUMNS[zoneIndex % 3].charAt(columnIndex))
                    .append(UTM_ROWS.charAt((row
                            + ((zoneIndex & 1) != 0 ? UTM_EVEN_ROW_SHIFT : 0))
                            % UTM_ROW_PERIOD));
        } else {
            boolean east = column >= UPS_EASTING_INDEX;
            int bandIndex = (north ? 2 : 0) + (east ? 1 : 0);
            int columnOffset = east
                    ? UPS_EASTING_INDEX
                    : north ? MIN_UPS_NORTH_INDEX : MIN_UPS_SOUTH_INDEX;
            int rowOffset = north
                    ? MIN_UPS_NORTH_INDEX
                    : MIN_UPS_SOUTH_INDEX;
            String columns = UPS_COLUMNS[bandIndex];
            String rows = UPS_ROWS[north ? 1 : 0];
            int columnIndex = column - columnOffset;
            int rowIndex = row - rowOffset;
            if (columnIndex < 0 || columnIndex >= columns.length()
                    || rowIndex < 0 || rowIndex >= rows.length()) {
                throw new ConvertToolsException(ErrorCode.OUTSIDE_MGRS_DOMAIN,
                        "UPS coordinate is outside the MGRS lettering grid."
                );
            }
            code.append(UPS_BANDS.charAt(bandIndex))
                    .append(columns.charAt(columnIndex))
                    .append(rows.charAt(rowIndex));
        }
        if (precision > 0) {
            appendDigits(code, x, column, precision);
            appendDigits(code, y, row, precision);
        }
        return code.toString();
    }

    private static void appendDigits(
            StringBuilder code,
            long micrometres,
            int tile,
            int precision
    ) {
        long withinTile = micrometres - tile * TILE_MICROMETRES;
        long divisor = 1;
        for (int k = 0; k < MAX_DIGITS - precision; k++) {
            divisor *= 10;
        }
        long value = Math.floorDiv(withinTile, divisor);
        DecimalText.appendPadded(code, value, precision);
    }

    private static int lookup(String alphabet, String source, int position) {
        return position < source.length()
                ? alphabet.indexOf(source.charAt(position))
                : -1;
    }

    private static boolean isAsciiDigit(char c) {
        return c >= '0' && c <= '9';
    }

    public static GridCell decode(String value) {
        return decode(value, true);
    }

    /**
     * Decodes MGRS to its grid square. With {@code center} the returned point
     * is the centre of the square, otherwise its south-west corner. Throws when
     * the square cannot lie in the stated zone and latitude band.
     */
    public static GridCell decode(String value, boolean center) {
        String source = normalize(value);
        if (TextInput.hasSplitDigits(value)) {
            throw new ConvertToolsException(ErrorCode.INVALID_MGRS,
                    "MGRS zone, easting and northing must not be split; "
                            + "easting and northing need the same number of digits."
            );
        }
        int position = 0;
        int zone = 0;
        while (position < source.length()
                && isAsciiDigit(source.charAt(position))) {
            if (position < 2) {
                zone = zone * 10 + (source.charAt(position) - '0');
            }
            position++;
        }
        if (position > 2) {
            throw new ConvertToolsException(ErrorCode.INVALID_MGRS,
                    "MGRS zone has more than two digits."
            );
        }
        if (position > 0 && !(zone >= 1 && zone <= 60)) {
            throw new ConvertToolsException(ErrorCode.INVALID_MGRS,
                    "MGRS zone must be from 1 to 60."
            );
        }
        boolean utm = position > 0;
        int band = lookup(utm ? LATITUDE_BANDS : UPS_BANDS, source, position);
        if (band < 0) {
            throw new ConvertToolsException(ErrorCode.INVALID_MGRS,
                    "Invalid MGRS latitude band letter."
            );
        }
        position++;
        boolean north = band >= (utm ? 10 : 2);
        if (source.length() - position < 2) {
            throw new ConvertToolsException(ErrorCode.INVALID_MGRS,
                    "MGRS must include the 100 km square letters."
            );
        }
        int column = lookup(
                utm ? UTM_COLUMNS[(zone - 1) % 3] : UPS_COLUMNS[band],
                source,
                position
        );
        if (column < 0) {
            throw new ConvertToolsException(ErrorCode.INVALID_MGRS,
                    "Invalid MGRS 100 km column letter."
            );
        }
        int row = lookup(
                utm ? UTM_ROWS : UPS_ROWS[north ? 1 : 0],
                source,
                position + 1
        );
        if (row < 0) {
            throw new ConvertToolsException(ErrorCode.INVALID_MGRS,
                    "Invalid MGRS 100 km row letter."
            );
        }
        position += 2;

        if (utm) {
            if (((zone - 1) & 1) != 0) {
                row = (row + UTM_ROW_PERIOD - UTM_EVEN_ROW_SHIFT)
                        % UTM_ROW_PERIOD;
            }
            band -= 10;
            row = utmRow(band, column, row);
            if (row == MAX_UTM_SOUTH_ROW) {
                throw new ConvertToolsException(ErrorCode.MGRS_SQUARE_NOT_IN_BAND,
                        "MGRS 100 km square is not in its zone and latitude band."
                );
            }
            row = north ? row : row + MAX_UTM_SOUTH_ROW;
            column += MIN_UTM_COLUMN;
        } else {
            boolean east = (band & 1) == 1;
            column += east
                    ? UPS_EASTING_INDEX
                    : north ? MIN_UPS_NORTH_INDEX : MIN_UPS_SOUTH_INDEX;
            row += north ? MIN_UPS_NORTH_INDEX : MIN_UPS_SOUTH_INDEX;
        }

        String digits = source.substring(position);
        for (int index = 0; index < digits.length(); index++) {
            if (!isAsciiDigit(digits.charAt(index))) {
                throw new ConvertToolsException(ErrorCode.INVALID_MGRS,
                        "MGRS digits contain a non-digit."
                );
            }
        }
        if (digits.length() % 2 != 0) {
            throw new ConvertToolsException(ErrorCode.INVALID_MGRS,
                    "MGRS must end with an even number of digits."
            );
        }
        int precision = digits.length() / 2;
        if (precision > 5) {
            throw new ConvertToolsException(ErrorCode.INVALID_MGRS,
                    "MGRS supports at most 5 digits per axis."
            );
        }
        long unit = 1;
        long x = column;
        long y = row;
        for (int index = 0; index < precision; index++) {
            unit *= 10;
            x = x * 10 + (digits.charAt(index) - '0');
            y = y * 10 + (digits.charAt(index + precision) - '0');
        }
        if (center) {
            unit *= 2;
            x = 2 * x + 1;
            y = 2 * y + 1;
        }
        double easting = (double) (TILE * x) / unit;
        double northing = (double) (TILE * y) / unit;
        CoordinatePoint point = UtmUps.inverse(
                utm ? zone : 0,
                north,
                easting,
                northing,
                false
        );
        long cellMetres = 1;
        for (int k = precision; k < 5; k++) {
            cellMetres *= 10;
        }
        return new GridCell(
                point,
                utm ? zone : 0,
                north,
                easting,
                northing,
                precision,
                cellMetres,
                center
        );
    }

    /**
     * Inserts spaces between MGRS parts for display: "38 S LC 39187 01405".
     * Returns the normalised input unchanged if it is not MGRS-shaped, and
     * keeps the spaces of a code that {@link #decode} refuses because of them.
     */
    public static String format(String value) {
        if (TextInput.hasSplitDigits(value)) {
            return TextInput.upperAscii(TextInput.strip(value));
        }
        String source = normalize(value);
        int zoneEnd = digitsEnd(source, 0);
        int lettersEnd = zoneEnd + 3;
        String bands = zoneEnd > 0 ? LATITUDE_BANDS : UPS_BANDS;
        if (zoneEnd > 2
                || lettersEnd > source.length()
                || bands.indexOf(source.charAt(zoneEnd)) < 0
                || LETTERS.indexOf(source.charAt(zoneEnd + 1)) < 0
                || LETTERS.indexOf(source.charAt(zoneEnd + 2)) < 0
                || digitsEnd(source, lettersEnd) < source.length()) {
            return source;
        }
        StringBuilder text = new StringBuilder(source.length() + 4);
        if (zoneEnd > 0) {
            text.append(source, 0, zoneEnd).append(' ');
        }
        text.append(source.charAt(zoneEnd)).append(' ')
                .append(source, zoneEnd + 1, lettersEnd);
        if (lettersEnd < source.length()) {
            int half = (lettersEnd + source.length()) / 2;
            text.append(' ').append(source, lettersEnd, half)
                    .append(' ').append(source, half, source.length());
        }
        return text.toString();
    }

    private static int digitsEnd(String text, int start) {
        int end = start;
        while (end < text.length() && isAsciiDigit(text.charAt(end))) {
            end++;
        }
        return end;
    }

    private static String normalize(String value) {
        return TextInput.compactCode(value);
    }

    private static void validatePrecision(int precision) {
        if (precision < 0 || precision > 5) {
            throw new ConvertToolsException(ErrorCode.INVALID_PRECISION,
                    "MGRS precision must be between 0 and 5."
            );
        }
    }
}
