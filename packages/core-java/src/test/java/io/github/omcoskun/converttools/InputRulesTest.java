package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.Coordinates;
import io.github.omcoskun.converttools.coordinates.core.Angles;
import io.github.omcoskun.converttools.coordinates.core.CoordinateMath;
import io.github.omcoskun.converttools.coordinates.format.CoordinateAxis;
import io.github.omcoskun.converttools.coordinates.format.DmsFormat;
import io.github.omcoskun.converttools.coordinates.grid.Mgrs;
import io.github.omcoskun.converttools.coordinates.model.CoordinateFormat;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;
import io.github.omcoskun.converttools.coordinates.model.CoordinateResult;
import io.github.omcoskun.converttools.coordinates.model.CoordinateSource;
import io.github.omcoskun.converttools.coordinates.model.CrsTransformation;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.CrsTransformer;
import io.github.omcoskun.converttools.units.LengthConverter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;

/**
 * What a text means. Reads contracts/angle-cases.csv, contracts/input-cases.csv
 * and test-vectors/mgrs-cell.csv, the files the JavaScript core also checks.
 */
public final class InputRulesTest {
    private InputRulesTest() {
    }

    public static void main(String[] args) throws IOException {
        Path vectors = Path.of(args.length > 0 ? args[0] : "contracts/test-vectors");
        Path contracts = vectors.toAbsolutePath().getParent();
        checkAngles(contracts.resolve("angle-cases.csv"));
        checkInputs(contracts.resolve("input-cases.csv"));
        checkMgrsCells(vectors.resolve("mgrs-cell.csv"));
        checkSourceGrid();
        checkFinerThanSource();
        checkBeyondUtm();
        checkEquator();
        checkLetterS();
        checkUtmText();
        checkWebMercator();
        checkNumbers();
        checkResolutionOrder();
        System.out.println("Java input rule tests passed.");
    }

    private static List<String[]> rows(Path file, String header) throws IOException {
        List<String> lines = Files.readAllLines(file, StandardCharsets.UTF_8);
        check(lines.get(0).equals(header), file.getFileName() + " header changed: " + lines.get(0));
        int columns = header.split(",", -1).length;
        List<String[]> result = new ArrayList<>();
        for (String line : lines.subList(1, lines.size())) {
            if (line.isBlank()) {
                continue;
            }
            String[] cells = line.split(",", -1);
            check(cells.length == columns, file.getFileName() + " bad row: " + line);
            for (int index = 0; index < cells.length; index++) {
                cells[index] = ErrorContractTest.unescape(cells[index]);
            }
            result.add(cells);
        }
        return result;
    }

    private static void checkAngles(Path file) throws IOException {
        List<String> failures = new ArrayList<>();
        List<String[]> rows = rows(file, "text,axis,expected,geographiclib");
        check(rows.size() == 188, "angle-cases.csv has " + rows.size() + " rows, not 188");
        for (String[] row : rows) {
            CoordinateAxis axis = "latitude".equals(row[1])
                    ? CoordinateAxis.LATITUDE
                    : CoordinateAxis.LONGITUDE;
            String actual;
            boolean good;
            try {
                double value = DmsFormat.parse(row[0], axis);
                actual = Double.toString(value);
                good = !row[2].matches("[A-Z_]+")
                        && Math.abs(value - Double.parseDouble(row[2])) <= 1e-12
                        && Double.compare(Math.signum(value),
                                Math.signum(Double.parseDouble(row[2]))) == 0;
            } catch (ConvertToolsException error) {
                actual = error.code().name();
                good = actual.equals(row[2]);
            }
            if (!good) {
                failures.add(row[0] + " (" + row[1] + "): " + actual + " != " + row[2]);
            }
        }
        report("angle-cases", rows.size(), failures);
    }

    private static void checkInputs(Path file) throws IOException {
        List<String> failures = new ArrayList<>();
        List<String[]> rows = rows(file, "id,operation,a,b,c,d,first,second");
        check(rows.size() == 57, "input-cases.csv has " + rows.size() + " rows, not 57");
        for (String[] row : rows) {
            double[] actual = switch (row[1]) {
                case "decimal-degrees" -> pair(Coordinates.fromDecimalDegrees(row[2], row[3]));
                case "utm-ups" -> pair(Coordinates.fromUtmUps(row[2], row[3], row[4], row[5]));
                case "utm-text" -> pair(Coordinates.fromUtmText(row[2]));
                case "utm-band" -> pair(Coordinates.fromUtmBand(row[2], row[3], row[4], row[5]));
                case "mgrs" -> pair(Coordinates.fromMgrs(row[2]));
                case "crs" -> {
                    CrsTransformation result =
                            CrsTransformer.transform(row[2], row[3], row[4], row[5]);
                    yield new double[]{result.x(), result.y()};
                }
                case "length" -> new double[]{Double.parseDouble(
                        LengthConverter.convert(row[2], row[3], row[4], 24).value()), 0};
                default -> throw new AssertionError("unknown operation " + row[1]);
            };
            if (!(Math.abs(actual[0] - Double.parseDouble(row[6])) <= 1e-12)
                    || !(Math.abs(actual[1] - Double.parseDouble(row[7])) <= 1e-12)) {
                failures.add(row[0] + ": " + actual[0] + ", " + actual[1]);
            }
        }
        report("input-cases", rows.size(), failures);
    }

    private static double[] pair(CoordinateSource source) {
        return new double[]{source.point().latitude(), source.point().longitude()};
    }

    private static void checkMgrsCells(Path file) throws IOException {
        List<String> failures = new ArrayList<>();
        List<String[]> rows = rows(file, "source,p0,p1,p2,p3,p4,p5,utm_ups");
        check(rows.size() > 1800, "mgrs-cell.csv is too short");
        int beyondUtm = 0;
        for (String[] row : rows) {
            CoordinateSource source = Coordinates.fromMgrs(row[0]);
            for (int precision = 0; precision <= 5; precision++) {
                String code = Coordinates.results(source, precision).mgrs().replace(" ", "");
                if (!code.equals(row[1 + precision])) {
                    failures.add(row[0] + " p" + precision + ": " + code);
                }
            }
            String[] grid = row[7].split(" ");
            String zone = grid[0].toUpperCase(java.util.Locale.ROOT);
            String letter = zone.substring(zone.length() - 1);
            String prefix = zone.length() == 1
                    ? "UPS " + letter
                    : Integer.parseInt(zone.substring(0, zone.length() - 1))
                            + (letter.equals("S") ? "south" : letter);
            String utmUps = Coordinates.results(source, 5).utmUps();
            // UTM ends at 80°S and 84°N; GeoConvert keeps the zone of such a
            // square, but fromUtmUps would refuse its own library's text.
            double latitude = source.point().latitude();
            if (zone.length() > 1 && (latitude < -80 || latitude >= 84)) {
                beyondUtm++;
                if (!utmUps.startsWith("UPS ")) {
                    failures.add(row[0] + ": " + utmUps);
                }
            } else if (!utmUps.equals(prefix + "  " + grid[1] + " E  " + grid[2] + " N")) {
                failures.add(row[0] + ": " + utmUps);
            }
        }
        report("mgrs-cell", rows.size(), failures);
        check(beyondUtm == 2, "squares beyond UTM: " + beyondUtm);
    }

    private static void checkSourceGrid() {
        CoordinateSource cell = Coordinates.fromMgrs("36SVK88002000");
        CoordinateSource moved = new CoordinateSource(
                new CoordinatePoint(39.5, 33.5),
                cell.kind(),
                cell.cellMetres(),
                cell.cellDegrees(),
                cell.sourceGrid()
        );
        equal(Coordinates.results(moved, 5).mgrs(),
                Coordinates.results(CoordinateSource.point(moved.point()), 5).mgrs(),
                "a changed point must not use the old grid coordinates");
        expect(ErrorCode.INVALID_ARGUMENT, () -> new CoordinateSource(
                cell.point(), CoordinateSource.Kind.CELL, null, 1.0, cell.sourceGrid()));
        for (double latitude : new double[]{Double.NaN, 90.1, -90.1, Double.POSITIVE_INFINITY}) {
            expect(ErrorCode.LATITUDE_OUT_OF_RANGE, () -> Mgrs.encode(
                    new GridCoordinate(36, true, 500000, 4420370), latitude, 5));
        }
    }

    private static void checkFinerThanSource() {
        CoordinateSource tenMetres = Coordinates.fromMgrs("36SVK88002000");
        for (int precision = 0; precision <= 5; precision++) {
            check(Coordinates.results(tenMetres, precision).mgrsFinerThanSource() == (precision == 5),
                    "10 m square at precision " + precision);
        }
        check(!Coordinates.results(Coordinates.fromMgrs("36SVK8800220000"), 5).mgrsFinerThanSource(), "1 m square");
        check(Coordinates.results(Coordinates.fromGars("574JK19"), 5).mgrsFinerThanSource(), "GARS");
        check(!Coordinates.results(Coordinates.fromGars("574JK19"), 0).mgrsFinerThanSource(), "GARS in 100 km");
        check(Coordinates.results(Coordinates.fromGeoref("NJJK5956"), 2).mgrsFinerThanSource(), "GEOREF");
        check(!Coordinates.results(Coordinates.fromDecimalDegrees("39.9", "32.8"), 5).mgrsFinerThanSource(), "point");
    }

    private static void checkBeyondUtm() {
        CoordinateSource square = Coordinates.fromMgrs("48XWU"); // centre at 84.18 degrees
        equal(Coordinates.results(square, 0).utmUps(), "UPS N  2610001.407 E  2215055.196 N", "square beyond UTM");
        CoordinatePoint back = Coordinates.fromUtmUps("0", "N", "2610001.407", "2215055.196").point();
        check(Math.abs(back.latitude() - square.point().latitude()) < 1e-8, "square beyond UTM read back");
        // The text of a point at 80°S or 84°N, rounded to millimetres, is read back too.
        for (double latitude : new double[] {-80, 83.9999999999}) {
            for (int longitude = -180; longitude < 180; longitude++) {
                CoordinateSource source = Coordinates.fromDecimalDegrees(latitude, longitude);
                String text = Coordinates.results(source, 5).utmUps();
                String[] parts = text.split(" +");
                CoordinatePoint read = Coordinates.fromUtmUps(
                        parts[0].replaceAll("\\D", ""), parts[0].replaceAll("\\d", ""), parts[1], parts[3]).point();
                check(Math.abs(read.latitude() - latitude) < 1e-8, longitude + ": " + text);
            }
        }
    }

    /**
     * "36S 304024 4085894" on a map is in latitude band S, 37° north. Read as
     * south it is a valid point 10,000 km away, so the bare letter is not guessed.
     */
    private static void checkLetterS() {
        int ambiguous = 0;
        int southern = 0;
        int refused = 0;
        for (String zone : new String[] {"0", "1", "31", "36", "60"}) {
            for (int column = 0; column <= 10; column++) {
                String easting = Double.toString(-1 + column * 100000.2);
                for (int northing = -50000; northing <= 10100000; northing += 25000) {
                    String metres = Integer.toString(northing);
                    String letter = outcome(() -> Coordinates.fromUtmUps(zone, "S", easting, metres));
                    String word = outcome(() -> Coordinates.fromUtmUps(zone, "south", easting, metres));
                    String band = outcome(() -> Coordinates.fromUtmBand(zone, "S", easting, metres));
                    boolean both = word.startsWith("Coord") && band.startsWith("Coord");
                    equal(letter, both ? "AMBIGUOUS_HEMISPHERE" : word, zone + "S " + easting + " " + metres);
                    equal(outcome(() -> Coordinates.fromUtmUps(zone, "N", easting, metres)),
                            outcome(() -> Coordinates.fromUtmUps(zone, "north", easting, metres)),
                            zone + "N " + easting + " " + metres);
                    if (both) {
                        ambiguous++;
                    } else if (word.startsWith("Coord")) {
                        southern++;
                    } else {
                        refused++;
                    }
                }
            }
        }
        check(ambiguous > 500 && southern > 500 && refused > 500,
                "letter S: " + ambiguous + " ambiguous, " + southern + " south, " + refused + " refused");

        equal(Coordinates.results(new CoordinatePoint(-51.822642, -58.445777), 5).utmUps(),
                "21south  400357.344 E  4257699.394 N", "southern UTM text");
        equal(Coordinates.results(Coordinates.fromUtmBand("36", "S", "304024", "4085894"), 5).utmUps(),
                "36N  304024.000 E  4085894.000 N", "band S UTM text");
        for (double latitude = -80; latitude < 0; latitude += 0.25) {
            double longitude = (latitude * 977) % 180;
            String text = Coordinates.results(new CoordinatePoint(latitude, longitude), 5).utmUps();
            String[] parts = text.split(" +");
            String zone = parts[0].replaceAll("\\D", "");
            String hemisphere = parts[0].replaceAll("\\d", "");
            equal(hemisphere, "south", text);
            CoordinatePoint back = Coordinates.fromUtmUps(zone, hemisphere, parts[1], parts[3]).point();
            check(Math.abs(back.latitude() - latitude) < 1e-8, latitude + ", " + longitude + ": " + text);
            expect(ErrorCode.INVALID_BAND, () -> Coordinates.fromUtmBand(zone, hemisphere, parts[1], parts[3]));
        }
    }

    /** fromUtmText only cuts the text up: the four values decide, as in fromUtmUps and fromUtmBand. */
    private static void checkUtmText() {
        String[] letters = {"N", "S", "n", "s", "north", "South", "C", "F", "k", "R", "T", "X", "I", "A", "nord"};
        String[] eastings = {"166021.443", "304024", "500000,5", "834000", "1000001", "3e5"};
        String[] northings = {"0", "1118414.183", "3540435", "4085894", "4257699.394", "4427759", "6200000", "9329005.1", "1e7"};
        for (String zone : new String[] {"0", "1", "36", "60", "61"}) {
            for (String letter : letters) {
                boolean band = letter.length() == 1 && "NSns".indexOf(letter.charAt(0)) < 0
                        && !letter.equals("I") && !letter.equals("A");
                for (String easting : eastings) {
                    for (String northing : northings) {
                        String expected = outcome(() -> band
                                ? Coordinates.fromUtmBand(zone, letter, easting, northing)
                                : Coordinates.fromUtmUps(zone, letter, easting, northing));
                        for (String text : new String[] {
                            zone + letter + " " + easting + " " + northing,
                            "\t" + zone + " " + letter + "\u00a0 " + easting + " E  " + northing + "\nN ",
                            zone + letter + " " + easting + "mE " + northing + "mn",
                        }) {
                            equal(outcome(() -> Coordinates.fromUtmText(text)), expected, text);
                        }
                    }
                }
            }
        }
        // Every text the library writes is read back to the same grid values.
        // Away from the zone borders, 80°S and 84°N: rounded to millimetres, a
        // point on one of them can lie just beyond it, in the next zone.
        for (double latitude = -89.9; latitude < 90; latitude += 0.5) {
            double longitude = (latitude * 977 + 0.123) % 180;
            for (int precision = 0; precision <= 5; precision += 5) {
                String text = Coordinates.results(new CoordinatePoint(latitude, longitude), precision).utmUps();
                CoordinateSource read = Coordinates.fromUtmText(text);
                equal(Coordinates.results(read, precision).utmUps(), text, "read back");
                check(Math.abs(read.point().latitude() - latitude) < 1e-8, latitude + ", " + longitude + ": " + text);
            }
        }
        for (String space : new String[] {" ", "\u00a0", "1", "N", "E", "mE"}) {
            String text = "36N 1" + space.repeat(200_000) + "x";
            check(!outcome(() -> Coordinates.fromUtmText(text)).startsWith("Coord"), "long text");
        }
    }

    private static String outcome(Supplier<CoordinateSource> call) {
        try {
            return call.get().toString();
        } catch (ConvertToolsException error) {
            return error.code().name();
        }
    }

    private static void checkEquator() {
        CoordinateResult south = Coordinates.results(
                Coordinates.fromUtmUps("36", "S", "500000", "10000000"), 5);
        equal(south.mgrs(), "36 M WE 00000 99999", "southern equator MGRS");
        equal(south.utmUps(), "36south  500000.000 E  10000000.000 N", "southern equator UTM");
        CoordinateResult north = Coordinates.results(
                Coordinates.fromUtmUps("36", "N", "500000", "0"), 5);
        equal(north.mgrs(), "36 N WF 00000 00000", "northern equator MGRS");
        equal(north.utmUps(), "36N  500000.000 E  0.000 N", "northern equator UTM");
    }

    private static void checkWebMercator() {
        // y = a·ln((1 + sin φ) / cos φ) computed with 70-digit arithmetic
        double[][] cases = {
                {0, 0, 0},
                {0.0001, 11.131949079333009, 5e-9},
                {45, 5621521.486192067, 5e-9},
                {-60.5, -8511908.69220489, 5e-9},
                {84.90881633501147, 19856451.278973078, 5e-9},
        };
        for (double[] row : cases) {
            double y = CrsTransformer.transform("4326", "3857", 0, row[0]).y();
            check(Math.abs(y - row[1]) <= row[2], "Web Mercator " + row[0] + ": " + y);
        }
    }

    private static void checkNumbers() {
        // The binary value of 0.125 is a tie; those of 1.005 and 2.675 lie below one.
        equal(CoordinateMath.fixed(0.125, 2), "0.13", "fixed 0.125");
        equal(CoordinateMath.fixed(-0.125, 2), "-0.13", "fixed -0.125");
        equal(CoordinateMath.fixed(1.005, 2), "1.00", "fixed 1.005");
        equal(CoordinateMath.fixed(2.675, 2), "2.67", "fixed 2.675");
        equal(CoordinateMath.fixed(5e-324, 8), "0.00000000", "fixed subnormal");
        equal(CoordinateMath.compactNumber(1200, 8), "1200", "compact 1200");
        equal(CoordinateMath.compactNumber(0.5, 8), "0.5", "compact 0.5");
        for (int turn = -720; turn <= 720; turn += 90) {
            double[] at45 = Angles.sincosd(turn + 45);
            check(Math.abs(at45[0]) == Math.sqrt(0.5) && Math.abs(at45[1]) == Math.sqrt(0.5),
                    "sincosd " + (turn + 45));
            double[] at30 = Angles.sincosd(turn + 30);
            double low = Math.min(Math.abs(at30[0]), Math.abs(at30[1]));
            check(low == 0.5, "sincosd " + (turn + 30) + ": " + low);
        }
        check(Angles.tand(45) == 1 && Angles.tand(-45) == -1, "tand 45");
    }

    private static void checkResolutionOrder() {
        List<CoordinateFormat> keys = new ArrayList<>(Coordinates.results(
                Coordinates.fromDecimalDegrees("39.9", "32.8"), 5).resolution().keySet());
        List<CoordinateFormat> sorted = new ArrayList<>(keys);
        sorted.sort(null);
        check(keys.equals(sorted), "resolution order changes: " + keys);
    }

    private static void report(String name, int rows, List<String> failures) {
        check(failures.isEmpty(), name + ": " + failures.size() + " failures\n  "
                + String.join("\n  ", failures.subList(0, Math.min(20, failures.size()))));
        System.out.println("ok " + name + " (" + rows + " rows)");
    }

    private static void expect(ErrorCode expected, Supplier<?> action) {
        try {
            action.get();
        } catch (ConvertToolsException error) {
            check(error.code() == expected, error.code() + " != " + expected);
            return;
        }
        throw new AssertionError("expected " + expected);
    }

    private static void equal(String actual, String expected, String label) {
        check(actual.equals(expected), label + ": " + actual + " != " + expected);
    }

    private static void check(boolean condition, String message) {
        if (!condition) {
            throw new AssertionError(message);
        }
    }
}
