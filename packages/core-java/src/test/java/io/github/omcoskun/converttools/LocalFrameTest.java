package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.model.EnuCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeocentricCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeodeticCoordinate;
import io.github.omcoskun.converttools.coordinates.model.NedCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.Geocentric;
import io.github.omcoskun.converttools.coordinates.projection.LocalFrame;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.function.Supplier;

/** East, north, up and north, east, down (contracts/test-vectors/local-frame.csv). */
public final class LocalFrameTest {
    private static final double METRES_PER_DEGREE = 6378137 * Math.PI / 180;

    private LocalFrameTest() {
    }

    public static void main(String[] args) throws IOException {
        Path vectors = Path.of(args.length > 0 ? args[0] : "contracts/test-vectors");
        checkVectors(vectors.resolve("local-frame.csv"));
        checkAxes();
        checkNorthEastDown();
        checkGeocentric();
        checkRoundTrip();
        checkErrors();
        System.out.println("Java local frame tests passed.");
    }

    private static void checkVectors(Path file) throws IOException {
        List<String> failures = new ArrayList<>();
        double largestForward = 0;
        double largestInverse = 0;
        List<Map<String, String>> rows = EvidenceTest.rows(file);
        for (Map<String, String> row : rows) {
            LocalFrame frame = LocalFrame.at(position(row, "origin_"));
            double difference;
            if (row.get("direction").equals("forward")) {
                EnuCoordinate actual = frame.toEnu(position(row, ""));
                difference = Math.max(Math.abs(actual.east() - number(row, "expected_east")),
                        Math.max(Math.abs(actual.north() - number(row, "expected_north")),
                                Math.abs(actual.up() - number(row, "expected_up"))));
                largestForward = Math.max(largestForward, difference);
            } else {
                GeodeticCoordinate actual = frame.fromEnu(new EnuCoordinate(
                        number(row, "east"), number(row, "north"), number(row, "up")));
                difference = separation(actual, position(row, "expected_"));
                largestInverse = Math.max(largestInverse, difference);
            }
            if (!(difference <= number(row, "tolerance_metres"))) {
                failures.add(row.get("id") + ": " + difference + " m");
            }
        }
        check(rows.size() == 2050, "local-frame.csv has " + rows.size() + " rows");
        check(failures.isEmpty(), failures.size() + " rows: " + failures.subList(0, Math.min(5, failures.size())));
        System.out.printf(Locale.ROOT, "Local frame: %d rows, largest difference %.2e m, inverse %.2e m%n",
                rows.size(), largestForward, largestInverse);
    }

    /** Where latitude 0 meets longitude 0, up is x, east is y and north is z. */
    private static void checkAxes() {
        GeodeticCoordinate origin = new GeodeticCoordinate(0, 0, 0);
        LocalFrame frame = LocalFrame.at(origin);
        equal(frame.origin(), origin, "origin");
        equal(frame.ecefToEnu(new GeocentricCoordinate(6378137 + 3, 1, 2)), new EnuCoordinate(1, 2, 3), "axes");
        equal(frame.enuToEcef(new EnuCoordinate(1, 2, 3)), new GeocentricCoordinate(6378137 + 3, 1, 2), "axes");

        // Each frame has its own origin, also at a pole and on the date line.
        for (GeodeticCoordinate place : List.of(new GeodeticCoordinate(39.9, 32.8, 900),
                new GeodeticCoordinate(90, 40, 10), new GeodeticCoordinate(-90, -70, 2800),
                new GeodeticCoordinate(-33.9, 151.2, 50), new GeodeticCoordinate(-33.9, -151.2, 50),
                new GeodeticCoordinate(10, 180, 0), new GeodeticCoordinate(10, -180, 0))) {
            LocalFrame other = LocalFrame.at(place);
            // Not -0, which would be another record and another text.
            equal(other.toEnu(place), new EnuCoordinate(0, 0, 0), "the origin itself");
            equal(other.toNed(place), new NedCoordinate(0, 0, 0), "the origin itself");
            EnuCoordinate above = other.toEnu(
                    new GeodeticCoordinate(place.latitude(), place.longitude(), place.height() + 100));
            near(above.up(), 100, 3e-9, "up");
            near(Math.hypot(above.east(), above.north()), 0, 3e-9, "straight up");
        }
        LocalFrame dateLine = LocalFrame.at(new GeodeticCoordinate(0, 179.9995, 0));
        near(dateLine.toEnu(new GeodeticCoordinate(0, -179.9995, 0)).east(),
                0.001 * METRES_PER_DEGREE, 1e-6, "east across the date line");
        check(dateLine.toEnu(new GeodeticCoordinate(0.001, 179.9995, 0)).north() > 110, "north");
    }

    private static void checkNorthEastDown() {
        LocalFrame frame = LocalFrame.at(new GeodeticCoordinate(39.9, 32.8, 900));
        Random random = new Random(31);
        for (int index = 0; index < 200; index++) {
            GeodeticCoordinate point = new GeodeticCoordinate(
                    38 + 4 * random.nextDouble(), 31 + 4 * random.nextDouble(), 5000 * random.nextDouble());
            EnuCoordinate enu = frame.toEnu(point);
            NedCoordinate ned = new NedCoordinate(enu.north(), enu.east(), -enu.up());
            equal(frame.toNed(point), ned, "toNed");
            equal(frame.fromNed(ned), frame.fromEnu(enu), "fromNed");
            GeocentricCoordinate ecef = frame.enuToEcef(enu);
            equal(frame.nedToEcef(ned), ecef, "nedToEcef");
            EnuCoordinate back = frame.ecefToEnu(ecef);
            equal(frame.ecefToNed(ecef), new NedCoordinate(back.north(), back.east(), -back.up()), "ecefToNed");
        }
    }

    /** The calls with latitude and longitude are those with x, y and z after Geocentric. */
    private static void checkGeocentric() {
        LocalFrame frame = LocalFrame.at(new GeodeticCoordinate(-33.9, 151.2, 50));
        Random random = new Random(32);
        for (int index = 0; index < 200; index++) {
            GeodeticCoordinate point = new GeodeticCoordinate(
                    180 * random.nextDouble() - 90, 360 * random.nextDouble() - 180, 1e6 * random.nextDouble());
            GeocentricCoordinate ecef = Geocentric.geodeticToEcef(point);
            equal(frame.toEnu(point), frame.ecefToEnu(ecef), "toEnu");
            EnuCoordinate enu = frame.toEnu(point);
            GeocentricCoordinate back = frame.enuToEcef(enu);
            equal(frame.fromEnu(enu), Geocentric.ecefToGeodetic(back.x(), back.y(), back.z()), "fromEnu");
            // A rotation keeps the distance.
            near(size(enu), Math.sqrt(square(ecef.x() - Geocentric.geodeticToEcef(frame.origin()).x())
                    + square(ecef.y() - Geocentric.geodeticToEcef(frame.origin()).y())
                    + square(ecef.z() - Geocentric.geodeticToEcef(frame.origin()).z())), 1e-8, "distance");
        }
    }

    private static void checkRoundTrip() {
        Random random = new Random(33);
        for (int index = 0; index < 20000; index++) {
            LocalFrame frame = LocalFrame.at(new GeodeticCoordinate(
                    180 * random.nextDouble() - 90, 360 * random.nextDouble() - 180, 9000 * random.nextDouble()));
            EnuCoordinate enu = new EnuCoordinate(1.4e6 * (random.nextDouble() - 0.5),
                    1.4e6 * (random.nextDouble() - 0.5), 1e5 * random.nextDouble());
            EnuCoordinate back = frame.toEnu(frame.fromEnu(enu));
            near(size(new EnuCoordinate(back.east() - enu.east(), back.north() - enu.north(),
                    back.up() - enu.up())), 0, 1e-8, "round trip " + frame.origin() + " " + enu);
        }
    }

    private static void checkErrors() {
        LocalFrame frame = LocalFrame.at(new GeodeticCoordinate(0, 0, 0));
        for (double bad : new double[]{Double.NaN, Double.POSITIVE_INFINITY}) {
            expect(ErrorCode.INVALID_NUMBER, () -> new EnuCoordinate(bad, 0, 0));
            expect(ErrorCode.INVALID_NUMBER, () -> new EnuCoordinate(0, bad, 0));
            expect(ErrorCode.INVALID_NUMBER, () -> new EnuCoordinate(0, 0, bad));
            expect(ErrorCode.INVALID_NUMBER, () -> new NedCoordinate(bad, 0, 0));
            expect(ErrorCode.INVALID_NUMBER, () -> new NedCoordinate(0, bad, 0));
            expect(ErrorCode.INVALID_NUMBER, () -> new NedCoordinate(0, 0, bad));
        }
        LocalFrame tilted = LocalFrame.at(new GeodeticCoordinate(45, 45, 0));
        double largest = Double.MAX_VALUE;
        expect(ErrorCode.INVALID_NUMBER, () -> tilted.enuToEcef(new EnuCoordinate(-largest, -largest, largest)));
        expect(ErrorCode.INVALID_NUMBER, () -> tilted.fromEnu(new EnuCoordinate(-largest, -largest, largest)));
        LocalFrame ankara = LocalFrame.at(new GeodeticCoordinate(39.933365, 32.859742, 938.25));
        expect(ErrorCode.INVALID_NUMBER, () -> ankara.ecefToEnu(new GeocentricCoordinate(largest, 0, 1e308)));
        expect(ErrorCode.INVALID_NUMBER, () -> ankara.ecefToNed(new GeocentricCoordinate(largest, 0, 1e308)));
        try {
            frame.toEnu(null);
        } catch (NullPointerException expected) {
            return;
        }
        throw new AssertionError("null was accepted");
    }

    /** Metres on the ground and in height; the longitude is free at a pole. */
    private static double separation(GeodeticCoordinate a, GeodeticCoordinate b) {
        double longitude = Math.IEEEremainder(a.longitude() - b.longitude(), 360)
                * Math.cos(Math.toRadians(b.latitude()));
        return Math.max(Math.abs(a.height() - b.height()),
                METRES_PER_DEGREE * Math.hypot(a.latitude() - b.latitude(), longitude));
    }

    private static GeodeticCoordinate position(Map<String, String> row, String prefix) {
        return new GeodeticCoordinate(number(row, prefix + "latitude"), number(row, prefix + "longitude"),
                number(row, prefix + "height"));
    }

    private static double size(EnuCoordinate enu) {
        return Math.sqrt(square(enu.east()) + square(enu.north()) + square(enu.up()));
    }

    private static double square(double value) {
        return value * value;
    }

    private static double number(Map<String, String> row, String column) {
        return Double.parseDouble(row.get(column));
    }

    private static void near(double actual, double expected, double tolerance, String label) {
        check(Math.abs(actual - expected) <= tolerance, label + ": " + actual + " != " + expected);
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

    private static void equal(Object actual, Object expected, String label) {
        check(actual.equals(expected), label + ": " + actual + " != " + expected);
    }

    private static void check(boolean condition, String message) {
        if (!condition) {
            throw new AssertionError(message);
        }
    }
}
