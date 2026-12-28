package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.Coordinates;
import io.github.omcoskun.converttools.coordinates.grid.Gars;
import io.github.omcoskun.converttools.coordinates.grid.Georef;
import io.github.omcoskun.converttools.coordinates.grid.Mgrs;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;
import io.github.omcoskun.converttools.coordinates.model.CoordinateSource;
import io.github.omcoskun.converttools.coordinates.model.GeodeticCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.Geocentric;
import io.github.omcoskun.converttools.coordinates.projection.UtmUps;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.function.Supplier;

/**
 * The calls that take one object instead of two numbers whose order can be
 * swapped. Each must give what the call with two numbers gives, and MGRS from a
 * source must keep the digits the source was entered with. The reference for
 * those digits is GeoConvert, in mgrs-cell.csv and mgrs-from-grid.csv. Reads
 * contracts/named-point-cases.csv, which the JavaScript core also checks.
 */
public final class NamedPointTest {
    private NamedPointTest() {
    }

    public static void main(String[] args) throws IOException {
        Path vectors = Path.of(args.length > 0 ? args[0] : "contracts/test-vectors");
        checkSameAsPositional();
        checkCases(vectors.toAbsolutePath().getParent().resolve("named-point-cases.csv"));
        checkMgrsOfCells(vectors.resolve("mgrs-cell.csv"));
        checkMgrsOfGridPoints(vectors.resolve("mgrs-from-grid.csv"));
        checkMgrsSameAsResults();
        checkMgrsOfForeignGrid();
        checkMgrsErrors();
        System.out.println("Java named point tests passed.");
    }

    private static void checkSameAsPositional() {
        Random random = new Random(20261227);
        List<CoordinatePoint> points = new ArrayList<>(List.of(
                new CoordinatePoint(90, 0), new CoordinatePoint(-90, 180),
                new CoordinatePoint(0, 0), new CoordinatePoint(-0.0, -0.0),
                new CoordinatePoint(84, 180), new CoordinatePoint(-80, -180)));
        for (int index = 0; index < 2000; index++) {
            points.add(randomPoint(random));
        }
        for (CoordinatePoint point : points) {
            double latitude = point.latitude();
            double longitude = point.longitude();
            double height = random.nextDouble() * 20000 - 10000;
            equal(UtmUps.forward(point), UtmUps.forward(latitude, longitude), "UtmUps.forward");
            equal(Geocentric.geodeticToEcef(point), Geocentric.geodeticToEcef(latitude, longitude),
                    "geodeticToEcef(CoordinatePoint)");
            equal(Geocentric.geodeticToEcef(new GeodeticCoordinate(latitude, longitude, height)),
                    Geocentric.geodeticToEcef(latitude, longitude, height),
                    "geodeticToEcef(GeodeticCoordinate)");
            equal(Mgrs.encode(point, 4), Mgrs.encode(latitude, longitude, 4), "Mgrs.encode");
            equal(Gars.encode(point), Gars.encode(longitude, latitude), "Gars.encode");
            equal(Georef.encode(point, 4), Georef.encode(longitude, latitude, 4), "Georef.encode");
            equal(Georef.encode(point), Georef.encode(point, 4), "Georef.encode, default precision");
        }
    }

    private static void checkCases(Path file) throws IOException {
        List<String> lines = Files.readAllLines(file, StandardCharsets.UTF_8);
        check(lines.get(0).startsWith("id,operation,a,b,c,d,first"), "named-point-cases.csv header changed");
        check(lines.size() == 1 + 31, "named-point-cases.csv has " + (lines.size() - 1) + " rows, not 31");
        for (String line : lines.subList(1, lines.size())) {
            String[] row = line.split(",", -1);
            String actual = switch (row[1]) {
                case "mgrs-of-point" -> Mgrs.encode(point(row), Integer.parseInt(row[4]));
                case "mgrs-of-mgrs" -> Mgrs.encode(Coordinates.fromMgrs(row[2]), Integer.parseInt(row[3]));
                case "mgrs-of-utm-ups" -> Mgrs.encode(
                        Coordinates.fromUtmUps(row[2], row[3], row[4], row[5]), 5);
                case "mgrs-of-utm-band" -> Mgrs.encode(
                        Coordinates.fromUtmBand(row[2], row[3], row[4], row[5]), 5);
                case "gars-of-point" -> Gars.encode(point(row));
                case "georef-of-point" -> Georef.encode(point(row), Integer.parseInt(row[4]));
                default -> throw new AssertionError("unknown operation: " + line);
            };
            equal(actual, row[6], row[0]);
        }
    }

    private static CoordinatePoint point(String[] row) {
        return new CoordinatePoint(Double.parseDouble(row[2]), Double.parseDouble(row[3]));
    }

    private static void checkMgrsOfCells(Path file) throws IOException {
        List<String> lines = Files.readAllLines(file, StandardCharsets.UTF_8);
        check(lines.get(0).startsWith("source,p0,p1,p2,p3,p4,p5,"), "mgrs-cell.csv header changed");
        check(lines.size() > 1800, "mgrs-cell.csv is too short");
        for (String line : lines.subList(1, lines.size())) {
            String[] row = line.split(",", -1);
            CoordinateSource source = Coordinates.fromMgrs(row[0]);
            for (int precision = 0; precision <= 5; precision++) {
                equal(Mgrs.encode(source, precision), row[1 + precision], row[0] + " p" + precision);
            }
        }
    }

    private static void checkMgrsOfGridPoints(Path file) throws IOException {
        List<String> lines = Files.readAllLines(file, StandardCharsets.UTF_8);
        check(lines.get(0).equals("id,zone,hemisphere,easting,northing,precision,expected_mgrs"),
                "mgrs-from-grid.csv header changed");
        int used = 0;
        int shortened = 0;
        for (String line : lines.subList(1, lines.size())) {
            String[] row = line.split(",", -1);
            CoordinateSource source;
            try {
                source = Coordinates.fromUtmUps(row[1], row[2], row[3], row[4]);
            } catch (ConvertToolsException outsideUtm) {
                continue; // MGRS squares reach past the latitudes of UTM.
            }
            // Coordinates in another zone than the point's own are not kept:
            // the code is then the one of the standard zone.
            if (UtmUps.forward(source.point()).zone() != Integer.parseInt(row[1])) {
                continue;
            }
            int precision = Integer.parseInt(row[5]);
            equal(Mgrs.encode(source, precision), row[6], row[0]);
            used++;
            if (!Mgrs.encode(source.point(), precision).equals(row[6])) {
                shortened++;
            }
        }
        check(used > 1000, "too few rows of mgrs-from-grid.csv used: " + used);
        // The point alone comes back a few nanometres short: this is why the
        // source has to be passed, and shows that the rows can tell.
        check(shortened > 50, "no row needs the grid coordinates: " + shortened);
    }

    private static void checkMgrsSameAsResults() {
        List<CoordinateSource> sources = new ArrayList<>(List.of(
                Coordinates.fromDecimalDegrees("39.933365", "32.859742"),
                Coordinates.fromDms("39°56'00.114\"N", "032°51'35.0712\"E"),
                Coordinates.fromUtmBand("36", "S", "488005", "4420005"),
                Coordinates.fromGars("425MP37"),
                Coordinates.fromGeoref("PJCJ51"),
                Coordinates.fromMgrs("48XWU"),
                Coordinates.fromMgrs("ZAH"),
                Coordinates.fromUtmUps("36", "S", "500000", "10000000"),
                Coordinates.fromUtmUps("0", "N", "2000000", "2000000")));
        // Grid coordinates that do not belong to the point must not be used.
        CoordinatePoint elsewhere = new CoordinatePoint(39.5, 33.5);
        GridCoordinate grid = new GridCoordinate(36, true, 488005, 4420005);
        sources.add(CoordinateSource.gridPoint(elsewhere, grid));
        sources.add(CoordinateSource.gridCell(elsewhere, 10, grid));
        sources.add(CoordinateSource.gridCell(elsewhere, 10));
        Random random = new Random(5);
        for (int index = 0; index < 1000; index++) {
            CoordinatePoint point = randomPoint(random);
            sources.add(CoordinateSource.point(point));
            GridCoordinate rounded = UtmUps.forward(point.latitude(), point.longitude());
            try {
                sources.add(Coordinates.fromUtmUps(
                        Integer.toString(rounded.zone()),
                        rounded.north() ? "north" : "south",
                        Long.toString(Math.round(rounded.easting())),
                        Long.toString(Math.round(rounded.northing()))));
            } catch (ConvertToolsException outsideUtm) {
                // Rounding moved the point over 84°N or 80°S.
            }
        }
        for (CoordinateSource source : sources) {
            for (int precision = 0; precision <= 5; precision++) {
                equal(Mgrs.encode(source, precision),
                        Coordinates.results(source, precision).mgrs().replace(" ", ""),
                        source + " p" + precision);
            }
        }
    }

    // The grid values a point was entered with count only while they describe
    // the point: same zone, same pole, within 1 µm.
    private static void checkMgrsOfForeignGrid() {
        equal(Mgrs.encode(CoordinateSource.gridPoint(
                        new CoordinatePoint(-90, 0),
                        new GridCoordinate(0, true, 2000000, 2000000)), 5),
                "BAN0000000000", "south pole with a north grid");
        CoordinateSource source =
                Coordinates.fromUtmUps("36", "N", "488016.0002", "4420371");
        equal(Mgrs.encode(source, 5), "36SVK8801620371", "entered grid");
        equal(Mgrs.encode(CoordinateSource.gridPoint(source.point(),
                        new GridCoordinate(36, true, 488015.9998, 4420371)), 5),
                "36SVK8801620371", "grid 0.4 mm away");
    }

    private static void checkMgrsErrors() {
        CoordinateSource source = Coordinates.fromMgrs("36SVK88002000");
        expect(ErrorCode.INVALID_PRECISION, () -> Mgrs.encode(source, 6));
        expect(ErrorCode.INVALID_PRECISION, () -> Mgrs.encode(source, -1));
        // Two errors at once: the same one is reported as by Coordinates.results.
        CoordinateSource impossible = CoordinateSource.gridCell(
                source.point(), 10, new GridCoordinate(36, true, 1e9, 0));
        for (int precision : new int[]{5, 6}) {
            ErrorCode expected = precision == 6
                    ? ErrorCode.INVALID_PRECISION
                    : ErrorCode.GRID_COORDINATE_OUT_OF_RANGE;
            expect(expected, () -> Coordinates.results(impossible, precision));
            expect(expected, () -> Mgrs.encode(impossible, precision));
        }
    }

    private static CoordinatePoint randomPoint(Random random) {
        return new CoordinatePoint(random.nextDouble() * 180 - 90, random.nextDouble() * 360 - 180);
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

    // The equals of a record compares doubles bit for bit.
    private static void equal(Object actual, Object expected, String label) {
        check(actual.equals(expected), label + ": " + actual + " != " + expected);
    }

    private static void check(boolean condition, String message) {
        if (!condition) {
            throw new AssertionError(message);
        }
    }
}
