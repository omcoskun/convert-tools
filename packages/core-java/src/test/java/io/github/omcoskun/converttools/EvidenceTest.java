package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.Coordinates;
import io.github.omcoskun.converttools.coordinates.format.CoordinateAxis;
import io.github.omcoskun.converttools.coordinates.format.DmsFormat;
import io.github.omcoskun.converttools.coordinates.format.NmeaFormat;
import io.github.omcoskun.converttools.coordinates.grid.Mgrs;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;
import io.github.omcoskun.converttools.coordinates.model.CrsTransformation;
import io.github.omcoskun.converttools.coordinates.model.GridCell;
import io.github.omcoskun.converttools.coordinates.projection.CrsTransformer;
import io.github.omcoskun.converttools.units.Rational;
import io.github.omcoskun.converttools.units.UnitCatalog;
import io.github.omcoskun.converttools.units.UnitConversion;
import io.github.omcoskun.converttools.units.UnitConverter;
import io.github.omcoskun.converttools.units.UnitDefinition;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * Guards the evidence itself: that the contract vectors are complete and their
 * tolerances tight, every MGRS 100 km square, exact rounding ties, and public
 * functions that no other test would miss if they broke. The mirror of
 * packages/core-js/test/evidence-*.test.mjs, with the same files and values.
 */
public final class EvidenceTest {
    private static final Pattern MANIFEST_ENTRY = Pattern.compile(
            "\"name\":\\s*\"([^\"]+)\",\\s*\"rows\":\\s*(\\d+),\\s*\"sha256\":\\s*\"([0-9a-f]{64})\""
    );
    private static final String REFRESH =
            "\nIf the change is intended: node contracts/tools/update-manifest.mjs FILE (contracts/README.md)";
    private static final String LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    /** Metres; the cap for UTM, UPS and ECEF, and for any file not listed in {@link #toleranceCap}. */
    private static final double STRICT = 1e-8;

    private final Path directory;

    private EvidenceTest(Path directory) {
        this.directory = directory;
    }

    public static void main(String[] args) throws IOException {
        EvidenceTest test = new EvidenceTest(
                Path.of(args.length > 0 ? args[0] : "contracts/test-vectors")
        );
        test.manifest();
        test.toleranceCaps();
        test.mgrsSquares();
        test.unusedUpsLetters();
        test.displayTies();
        test.fromDdm();
        test.normalizeEpsg();
        test.formattedCrs();
        test.convertToAll();
        test.rationals();
        System.out.println("Java evidence tests passed.");
    }

    // ------------------------------------------------------- contract files

    private List<String> vectorFiles() throws IOException {
        try (Stream<Path> files = Files.list(directory)) {
            return files.map(file -> file.getFileName().toString())
                    .filter(name -> !name.equals("manifest.json") && !name.startsWith("."))
                    .sorted()
                    .toList();
        }
    }

    private void manifest() throws IOException {
        String json = Files.readString(directory.resolve("manifest.json"), StandardCharsets.UTF_8);
        List<String> failures = new ArrayList<>();
        List<String> names = new ArrayList<>();
        Matcher entry = MANIFEST_ENTRY.matcher(json);
        while (entry.find()) {
            String name = entry.group(1);
            names.add(name);
            Path file = directory.resolve(name);
            if (!Files.exists(file)) {
                continue;
            }
            byte[] bytes = Files.readAllBytes(file);
            long lines = new String(bytes, StandardCharsets.UTF_8).lines().filter(line -> !line.isEmpty()).count();
            long rows = name.endsWith(".csv") ? lines - 1 : lines;
            if (rows != Long.parseLong(entry.group(2))) {
                failures.add(name + ": " + rows + " rows, manifest says " + entry.group(2));
            }
            if (!sha256(bytes).equals(entry.group(3))) {
                failures.add(name + ": SHA-256 " + sha256(bytes) + ", manifest says " + entry.group(3));
            }
        }
        names.sort(null);
        if (!names.equals(vectorFiles())) {
            TreeSet<String> difference = new TreeSet<>(names);
            difference.addAll(vectorFiles());
            difference.removeIf(name -> names.contains(name) && Files.exists(directory.resolve(name)));
            failures.add("manifest and directory differ: " + difference);
        }
        check("manifest", failures, REFRESH);
        equal("holdout.txt", "enabled", Files.readString(directory.resolve("holdout.txt")).trim());
    }

    /**
     * The largest tolerance a row may carry. A row that needs more is a finding
     * to explain, not a cap to raise. UTM and UPS: the largest error measured is
     * 4.8 nm, while one wrong series coefficient moves points by 42 to 196 nm.
     */
    private static double toleranceCap(String file, String column, Map<String, String> row) {
        return switch (file) {
            // Web Mercator is computed by another formula in the reference (4 nm).
            case "coordinate-projections.csv" -> STRICT;
            // Distance 7.5 nm, position 7.0 nm, azimuth as an offset of the end point
            // 9.2 nm; one wrong series coefficient moves the end point by up to 63 nm.
            case "geodesic-direct-ellipsoids.csv", "geodesic-direct.csv",
                    "geodesic-ellipsoids.csv", "geodesic-wgs84.csv" -> 1.5e-8;
            case "triaxial-direct.csv", "triaxial-inverse.csv" -> 1e-10 * number(row, "b");
            case "triaxial-caustic.csv", "triaxial-cut-locus.csv",
                    "triaxial-shortest.csv" -> 1e-13 * number(row, "b");
            case "triaxial-direct-accuracy.csv", "triaxial-umbilic-far.csv" -> 5e-14 * number(row, "b");
            case "ecef.csv" -> ecefCap(column, row);
            case "grid-factors.csv" -> column.endsWith("_degrees") ? 1e-11 : 1e-13;
            default -> STRICT;
        };
    }

    private static double ecefCap(String column, Map<String, String> row) {
        if (column.endsWith("_degrees")) {
            return 1e-11;
        }
        if (row.get("direction").equals("forward")) {
            return STRICT;
        }
        // Beyond 1e9 m one ulp of the height is larger than 1e-8 m.
        double distance = Math.hypot(Math.hypot(number(row, "x"), number(row, "y")), number(row, "z"));
        return distance > 1e9 ? 1.001e-15 * Math.abs(number(row, "expected_height")) : STRICT;
    }

    private void toleranceCaps() throws IOException {
        List<String> failures = new ArrayList<>();
        int checked = 0;
        for (String name : vectorFiles()) {
            if (!name.endsWith(".csv")) {
                continue;
            }
            for (Map<String, String> row : read(name)) {
                for (Map.Entry<String, String> cell : row.entrySet()) {
                    // Empty where the row does not measure that quantity.
                    if (!cell.getKey().toLowerCase(Locale.ROOT).contains("tolerance") || cell.getValue().isEmpty()) {
                        continue;
                    }
                    checked++;
                    double cap = toleranceCap(name, cell.getKey(), row);
                    if (!(Double.parseDouble(cell.getValue()) <= cap)) {
                        failures.add(name + " " + row.get("id") + ": " + cell.getKey() + " " + cell.getValue() + " > " + cap);
                    }
                }
            }
        }
        if (checked <= 20000) {
            failures.add("only " + checked + " tolerances found");
        }
        check("tolerance caps", failures, "");
    }

    // ----------------------------------------------------------------- MGRS

    /** "CODE ZONE HEMISPHERE EASTING NORTHING" of the centre, or null if refused. */
    private static String describe(String code) {
        try {
            GridCell cell = Mgrs.decode(code, true);
            return code + " " + cell.zone() + (cell.north() ? " N " : " S ")
                    + whole(cell.easting()) + " " + whole(cell.northing()) + "\n";
        } catch (ConvertToolsException error) {
            if (error.code() != ErrorCode.INVALID_MGRS && error.code() != ErrorCode.MGRS_SQUARE_NOT_IN_BAND) {
                throw error;
            }
            return null;
        }
    }

    private static String whole(double value) {
        return value == Math.rint(value) ? Long.toString((long) value) : Double.toString(value);
    }

    /**
     * Every 100 km square the lettering allows, in every zone and band: which
     * ones are accepted and where they lie, against GeoConvert
     * (contracts/README.md explains the columns of mgrs-squares.csv).
     */
    private void mgrsSquares() throws IOException {
        List<String> failures = new ArrayList<>();
        int totalCandidates = 0;
        int totalAccepted = 0;
        for (Map<String, String> row : read("mgrs-squares.csv")) {
            String band = row.get("band");
            int zones = Integer.parseInt(row.get("zones"));
            String[] columnSets = row.get("columns").split("\\|");
            StringBuilder lines = new StringBuilder();
            int candidates = 0;
            int accepted = 0;
            for (int zone = Math.min(1, zones); zone <= zones; zone++) {
                String prefix = zone == 0 ? "" : (zone < 10 ? "0" : "") + zone;
                for (char column : columnSets[zone == 0 ? 0 : (zone - 1) % 3].toCharArray()) {
                    for (char rowLetter : row.get("rows").toCharArray()) {
                        candidates++;
                        String line = describe(prefix + band + column + rowLetter);
                        if (line != null) {
                            accepted++;
                            lines.append(line);
                        }
                    }
                }
            }
            totalCandidates += candidates;
            totalAccepted += accepted;
            String counts = accepted + " of " + candidates;
            String expected = row.get("accepted") + " of " + row.get("candidates");
            if (!counts.equals(expected)) {
                failures.add("band " + band + ": " + counts + " accepted, expected " + expected);
            } else if (!sha256(lines.toString().getBytes(StandardCharsets.UTF_8)).equals(row.get("accepted_sha256"))) {
                failures.add("band " + band + ": other squares or other positions than GeoConvert -u -p 0");
            }
        }
        check("MGRS 100 km squares", failures, "");
        equal("MGRS 100 km squares", "98692 of 192772", totalAccepted + " of " + totalCandidates);
    }

    private void unusedUpsLetters() throws IOException {
        List<String> accepted = new ArrayList<>();
        int refused = 0;
        for (Map<String, String> row : read("mgrs-squares.csv")) {
            if (!row.get("zones").equals("0")) {
                continue;
            }
            for (char column : LETTERS.toCharArray()) {
                for (char rowLetter : LETTERS.toCharArray()) {
                    if (row.get("columns").indexOf(column) >= 0 && row.get("rows").indexOf(rowLetter) >= 0) {
                        continue;
                    }
                    String line = describe(row.get("band") + column + rowLetter);
                    if (line == null) {
                        refused++;
                    } else {
                        accepted.add(line);
                    }
                }
            }
        }
        check("unused UPS letters", accepted, "");
        equal("unused UPS letters", 4 * 24 * 24 - 772, refused);
    }

    // -------------------------------------------------------- display text

    /** Exact ties of the last displayed digit go to the even digit, as in GeographicLib. */
    private void displayTies() throws IOException {
        List<String> failures = new ArrayList<>();
        for (Map<String, String> row : read("display-ties.csv")) {
            CoordinateAxis axis = row.get("axis").equals("longitude") ? CoordinateAxis.LONGITUDE : CoordinateAxis.LATITUDE;
            boolean dms = row.get("format").equals("dms");
            int digits = Integer.parseInt(row.get("digits"));
            double value = number(row, "value");
            // 39°07'01.9"N -> 39:07:01.9N, GeographicLib's separator.
            String text = (dms ? DmsFormat.formatDms(value, axis, digits) : DmsFormat.formatDdm(value, axis, digits))
                    .replace("°", ":")
                    .replace("'", dms ? ":" : "")
                    .replace("\"", "");
            if (!text.equals(row.get("expected"))) {
                failures.add(row.get("id") + ": " + row.get("value") + " gives " + text + ", not " + row.get("expected"));
            }
            if (dms) {
                continue;
            }
            String nmea = NmeaFormat.formatNmea(value, axis, digits);
            if (!nmea.equals(row.get("expected").replace(":", ""))) {
                failures.add(row.get("id") + ": NMEA " + nmea + ", not " + row.get("expected").replace(":", ""));
            }
        }
        check("display ties", failures, "");
    }

    // ---------------------------------------------------- public functions

    private void fromDdm() {
        Object[][] cases = {
            {"39°56.25'N", "032°51.75'E", 39.9375, 32.8625},
            {"39°56.25'S", "032°51.75'W", -39.9375, -32.8625},
            {"12°30'N", "170°15'W", 12.5, -170.25},
            {"-12 30.75", "170 15.375", -12.5125, 170.25625},
        };
        for (Object[] item : cases) {
            CoordinatePoint point = Coordinates.fromDdm((String) item[0], (String) item[1]).point();
            equal("fromDdm " + item[0], List.of(item[2], item[3]), List.of(point.latitude(), point.longitude()));
        }
        fails("fromDdm with swapped axes", ErrorCode.INVALID_ANGLE,
                () -> Coordinates.fromDdm("032°51.75'E", "39°56.25'N"));
    }

    private void normalizeEpsg() {
        for (String value : List.of("EPSG:32636", "epsg:32636", " 32636 ")) {
            equal("normalizeEpsg " + value, "EPSG:32636", CrsTransformer.normalizeEpsg(value));
        }
        equal("normalizeEpsg int", "EPSG:32636", CrsTransformer.normalizeEpsg(32636));
        for (String value : List.of("EPSG:4258", "EPSG:32600", "EPSG:32661", "EPSG:32761", "WGS84", "")) {
            fails("normalizeEpsg " + value, ErrorCode.UNSUPPORTED_CRS, () -> CrsTransformer.normalizeEpsg(value));
        }
        for (String range : CrsTransformer.SUPPORTED_CRS) {
            for (String code : range.split("–")) {
                equal("normalizeEpsg " + code, code, CrsTransformer.normalizeEpsg(code));
            }
        }
    }

    private void formattedCrs() throws IOException {
        String[][] cases = {
            {"32.123456789", "-39.5", "32.12345679", "-39.5"},
            {"100", "10.10", "100", "10.1"},
            {"-0.000000014", "89.999999996", "-0.00000001", "90"},
        };
        for (String[] item : cases) {
            CrsTransformation result = CrsTransformer.transform("EPSG:4326", "EPSG:4326", item[0], item[1]);
            equal("formattedX of " + item[0], item[2], result.formattedX());
            equal("formattedY of " + item[1], item[3], result.formattedY());
        }
        List<String> failures = new ArrayList<>();
        for (Map<String, String> row : read("coordinate-projections.csv")) {
            CrsTransformation result = CrsTransformer.transform(
                    "EPSG:4326", row.get("target_crs"), row.get("longitude"), row.get("latitude"));
            String[] texts = {result.formattedX(), result.formattedY()};
            double[] values = {result.x(), result.y()};
            for (int index = 0; index < 2; index++) {
                // Half a unit of the eighth decimal, and the ulp of a 20,000 km value.
                if (!texts[index].matches("-?\\d+(\\.\\d{0,7}[1-9])?")
                        || !(Math.abs(Double.parseDouble(texts[index]) - values[index]) <= 5e-9 + 3.8e-9)) {
                    failures.add(row.get("id") + ": " + texts[index] + " for " + values[index]);
                }
            }
        }
        check("formatted CRS coordinates", failures, "");
    }

    /**
     * Java has no convertToAll: the same table through the unit catalogue.
     * Exact fractions and 18-decimal text were worked out from the unit
     * definitions (1 NM = 1852 m, 1 ft = 0.3048 m, 1 US survey foot =
     * 1200/3937 m, 6400 NATO mils = 360 degrees) with a separate rational type.
     */
    private void convertToAll() {
        toAll("1.5", "nautical-mile", List.of(
                "millimetre 2778000 2778000/1",
                "centimetre 277800 277800/1",
                "metre 2778 2778/1",
                "kilometre 2.778 1389/500",
                "inch 109370.078740157480314961 13890000/127",
                "foot 9114.173228346456692913 1157500/127",
                "yard 3038.057742782152230971 1157500/381",
                "mile 1.726169172035313768 57875/33528",
                "us-survey-foot 9114.155 1822831/200",
                "fathom 1519.028871391076115486 578750/381",
                "data-mile 1.519028871391076115 2315/1524"
        ));
        toAll("1", "foot", List.of(
                "millimetre 304.8 1524/5",
                "centimetre 30.48 762/25",
                "metre 0.3048 381/1250",
                "kilometre 0.0003048 381/1250000",
                "inch 12 12/1",
                "yard 0.333333333333333333 1/3",
                "mile 0.000189393939393939 1/5280",
                "nautical-mile 0.000164578833693305 381/2315000",
                "us-survey-foot 0.999998 499999/500000",
                "fathom 0.166666666666666667 1/6",
                "data-mile 0.000166666666666667 1/6000"
        ));
        toAll("90", "angle", "degree", List.of(
                "arcminute 5400 5400/1",
                "arcsecond 324000 324000/1",
                "nato-mil 1600 1600/1",
                "gon 100 100/1",
                "turn 0.25 1/4"
        ));
        toAll("1", "angle", "nato-mil", List.of(
                "degree 0.05625 9/160",
                "arcminute 3.375 27/8",
                "arcsecond 202.5 405/2",
                "gon 0.0625 1/16",
                "turn 0.00015625 1/6400"
        ));
    }

    private static void toAll(String input, String from, List<String> expected) {
        toAll(input, "length", from, expected);
    }

    private static void toAll(String input, String category, String from, List<String> expected) {
        List<String> actual = UnitCatalog.category(category).units().stream()
                .map(UnitDefinition::id)
                .filter(unit -> !unit.equals(from))
                .map(unit -> {
                    UnitConversion result = UnitConverter.convert(input, category, from, unit, 18);
                    return unit + " " + result.value() + " " + fraction(result.exactValue());
                })
                .toList();
        equal(input + " " + from + " to every unit", expected, actual);
    }

    private void rationals() {
        Rational half = Rational.of(1, 2);
        Rational third = Rational.of(1, 3);
        equal("1/2 - 1/3", "1/6", fraction(half.subtract(third)));
        equal("1/3 - 1/2", "-1/6", fraction(third.subtract(half)));
        equal("1/2 - 1/2", "0/1", fraction(half.subtract(half)));
        equal("1/2 + 1/3", "5/6", fraction(half.add(third)));
        fails("zero denominator", ErrorCode.DIVISION_BY_ZERO, () -> Rational.of(1, 0));
        fails("division by zero", ErrorCode.DIVISION_BY_ZERO, () -> half.divide(Rational.of(0, 1)));
    }

    private static String fraction(Rational value) {
        return value.numerator() + "/" + value.denominator();
    }

    // -------------------------------------------------------------- helpers

    private static void check(String name, List<String> failures, String hint) {
        if (!failures.isEmpty()) {
            throw new AssertionError(name + ": " + failures.size() + " failed\n  "
                    + String.join("\n  ", failures.subList(0, Math.min(15, failures.size()))) + hint);
        }
        System.out.println("ok " + name);
    }

    private static void equal(String name, Object expected, Object actual) {
        if (!expected.equals(actual)) {
            throw new AssertionError(name + ": expected " + expected + ", got " + actual);
        }
    }

    private static void fails(String name, ErrorCode expected, Runnable operation) {
        try {
            operation.run();
        } catch (ConvertToolsException error) {
            equal(name, expected, error.code());
            return;
        }
        throw new AssertionError(name + ": expected " + expected + ", got a result");
    }

    private static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException exception) {
            throw new AssertionError(exception);
        }
    }

    private List<Map<String, String>> read(String name) throws IOException {
        return rows(directory.resolve(name));
    }

    /** The rows of a CSV file by column name. No contract file has quoted cells. */
    static List<Map<String, String>> rows(Path file) throws IOException {
        List<String> lines = Files.readAllLines(file, StandardCharsets.UTF_8);
        String[] header = lines.get(0).split(",", -1);
        List<Map<String, String>> rows = new ArrayList<>();
        for (String line : lines.subList(1, lines.size())) {
            String[] cells = line.split(",", -1);
            if (cells.length != header.length) {
                throw new AssertionError(file + ": " + cells.length + " cells in " + line);
            }
            Map<String, String> row = new LinkedHashMap<>();
            for (int column = 0; column < header.length; column++) {
                row.put(header[column], cells[column]);
            }
            rows.add(row);
        }
        return rows;
    }

    private static double number(Map<String, String> row, String column) {
        return Double.parseDouble(row.get(column));
    }
}
