package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.model.GeocentricCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeodeticCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.Geocentric;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;

/** Contract checks for WGS 84 geodetic/ECEF conversions (contracts/test-vectors/ecef.csv). */
public final class EcefTest {
    private EcefTest() {
    }

    public static void main(String[] args) throws IOException {
        Path directory = args.length > 0
                ? Path.of(args[0])
                : Path.of("contracts", "test-vectors");
        testVectors(directory.resolve("ecef.csv"));
        testRoundTrip();
        testSubnormalX();
        testExactZeros();
        System.out.println("Java ECEF contract tests passed.");
    }

    private static void testVectors(Path file) throws IOException {
        List<String> lines = Files.readAllLines(file, StandardCharsets.UTF_8);
        String[] header = lines.get(0).split(",", -1);
        Map<String, Integer> column = new HashMap<>();
        for (int index = 0; index < header.length; index++) {
            column.put(header[index], index);
        }
        List<String> failures = new ArrayList<>();
        double maximumForward = 0;
        double maximumLatitude = 0;
        double maximumLongitude = 0;
        double maximumHeight = 0;
        int forwardRows = 0;
        int reverseRows = 0;
        for (String line : lines.subList(1, lines.size())) {
            if (line.isBlank()) {
                continue;
            }
            String[] cells = line.split(",", -1);
            String id = cells[column.get("id")];
            String direction = cells[column.get("direction")];
            if ("forward".equals(direction)) {
                forwardRows++;
                double latitude = Double.parseDouble(cells[column.get("latitude")]);
                double longitude = Double.parseDouble(cells[column.get("longitude")]);
                double height = Double.parseDouble(cells[column.get("height")]);
                GeocentricCoordinate actual;
                try {
                    actual = Geocentric.geodeticToEcef(latitude, longitude, height);
                } catch (RuntimeException error) {
                    failures.add(id + ": threw " + error);
                    continue;
                }
                double difference = Math.max(
                        Math.abs(actual.x() - Double.parseDouble(cells[column.get("expected_x")])),
                        Math.max(
                                Math.abs(actual.y() - Double.parseDouble(cells[column.get("expected_y")])),
                                Math.abs(actual.z() - Double.parseDouble(cells[column.get("expected_z")]))
                        )
                );
                maximumForward = Math.max(maximumForward, difference);
                double tolerance = Math.max(
                        Double.parseDouble(cells[column.get("tolerance_x_metres")]),
                        Math.max(
                                Double.parseDouble(cells[column.get("tolerance_y_metres")]),
                                Double.parseDouble(cells[column.get("tolerance_z_metres")]))
                );
                if (!(difference <= tolerance)) {
                    failures.add(id + ": off by " + difference + " m");
                }
            } else if ("reverse".equals(direction)) {
                reverseRows++;
                double x = Double.parseDouble(cells[column.get("x")]);
                double y = Double.parseDouble(cells[column.get("y")]);
                double z = Double.parseDouble(cells[column.get("z")]);
                GeodeticCoordinate actual;
                try {
                    actual = Geocentric.ecefToGeodetic(x, y, z);
                } catch (RuntimeException error) {
                    failures.add(id + ": threw " + error);
                    continue;
                }
                double latitudeDifference = Math.abs(
                        actual.latitude() - Double.parseDouble(cells[column.get("expected_latitude")]));
                double heightDifference = Math.abs(
                        actual.height() - Double.parseDouble(cells[column.get("expected_height")]));
                maximumLatitude = Math.max(maximumLatitude, latitudeDifference);
                maximumHeight = Math.max(maximumHeight, heightDifference);
                if (!(latitudeDifference <= Double.parseDouble(
                        cells[column.get("tolerance_latitude_degrees")]))) {
                    failures.add(id + ": latitude off by " + latitudeDifference + " deg");
                }
                if (!(heightDifference <= Double.parseDouble(
                        cells[column.get("tolerance_height_metres")]))) {
                    failures.add(id + ": height off by " + heightDifference + " m");
                }
                if (x != 0 || y != 0) {
                    double longitudeDifference = angularDifference(
                            actual.longitude(),
                            Double.parseDouble(cells[column.get("expected_longitude")])
                    );
                    maximumLongitude = Math.max(maximumLongitude, longitudeDifference);
                    if (!(longitudeDifference <= Double.parseDouble(
                            cells[column.get("tolerance_longitude_degrees")]))) {
                        failures.add(id + ": longitude off by " + longitudeDifference + " deg");
                    }
                }
            } else {
                failures.add(id + ": unknown direction " + direction);
            }
        }
        System.out.println("ecef.csv forward rows: " + forwardRows
                + ", max " + maximumForward + " m");
        System.out.println("ecef.csv reverse rows: " + reverseRows
                + ", max latitude " + maximumLatitude + " deg, max longitude "
                + maximumLongitude + " deg, max height " + maximumHeight + " m");
        if (!failures.isEmpty()) {
            throw new AssertionError("ecef.csv: " + failures.size() + " rows failed\n  "
                    + String.join("\n  ", failures.subList(0, Math.min(15, failures.size()))));
        }
    }

    private static void testRoundTrip() {
        Random random = new Random(0xECEF);
        double maximumLatitude = 0;
        double maximumLongitude = 0;
        double maximumHeight = 0;
        List<String> failures = new ArrayList<>();
        for (int index = 0; index < 10000; index++) {
            double latitude = Math.asin(random.nextDouble() * 2 - 1) * 180 / Math.PI;
            double longitude = random.nextDouble() * 360 - 180;
            double height = random.nextDouble() * 110000 - 10000;
            GeocentricCoordinate ecef = Geocentric.geodeticToEcef(latitude, longitude, height);
            GeodeticCoordinate restored = Geocentric.ecefToGeodetic(ecef.x(), ecef.y(), ecef.z());
            double latitudeDifference = Math.abs(restored.latitude() - latitude);
            double longitudeDifference = angularDifference(restored.longitude(), longitude);
            double heightDifference = Math.abs(restored.height() - height);
            maximumLatitude = Math.max(maximumLatitude, latitudeDifference);
            maximumLongitude = Math.max(maximumLongitude, longitudeDifference);
            maximumHeight = Math.max(maximumHeight, heightDifference);
            if (!(latitudeDifference <= 1e-11)
                    || !(longitudeDifference <= 1e-11)
                    || !(heightDifference <= 1e-8)) {
                failures.add("point-" + index + ": " + latitudeDifference + " deg, "
                        + longitudeDifference + " deg, " + heightDifference + " m");
            }
        }
        System.out.println("round trip: max latitude " + maximumLatitude
                + " deg, max longitude " + maximumLongitude + " deg, max height "
                + maximumHeight + " m");
        if (!failures.isEmpty()) {
            throw new AssertionError("round trip: " + failures.size() + " points failed\n  "
                    + String.join("\n  ", failures.subList(0, Math.min(15, failures.size()))));
        }
    }

    private static void testSubnormalX() {
        // CartConvert cannot parse 5e-324, so this branch is checked directly.
        GeodeticCoordinate result = Geocentric.ecefToGeodetic(5e-324, 0, 1);
        require(result.latitude() == 90, "subnormal x latitude");
        require(result.longitude() == 0, "subnormal x longitude");
        require(Math.abs(result.height() - (1 - 6356752.314245179)) <= 1e-9,
                "subnormal x height");
    }

    private static void testExactZeros() {
        GeocentricCoordinate north = Geocentric.geodeticToEcef(90, 0, 0);
        require(north.x() == 0 && north.y() == 0, "north pole x/y must be zero");
        require(north.z() == 6356752.314245179, "north pole z");
        GeocentricCoordinate south = Geocentric.geodeticToEcef(-90, 0, 0);
        require(south.x() == 0 && south.y() == 0, "south pole x/y must be zero");
        require(south.z() == -6356752.314245179, "south pole z");
        GeocentricCoordinate equator = Geocentric.geodeticToEcef(0, 0, 0);
        require(equator.x() == 6378137 && equator.y() == 0 && equator.z() == 0,
                "equator x/y/z");
        GeodeticCoordinate centre = Geocentric.ecefToGeodetic(0, 0, 0);
        require(centre.latitude() == 90 && centre.longitude() == 0,
                "centre latitude/longitude");
        require(centre.height() == -6356752.314245179, "centre height");
    }

    private static double angularDifference(double actual, double expected) {
        double delta = (actual - expected) % 360;
        if (delta < -180) {
            delta += 360;
        } else if (delta > 180) {
            delta -= 360;
        }
        return Math.abs(delta);
    }

    private static void require(boolean condition, String message) {
        if (!condition) {
            throw new AssertionError(message);
        }
    }
}
