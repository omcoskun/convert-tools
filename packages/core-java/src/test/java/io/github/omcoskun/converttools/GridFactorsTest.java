package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.core.TransverseMercator;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GridFactors;
import io.github.omcoskun.converttools.coordinates.projection.UtmUps;
import io.github.omcoskun.converttools.geodesy.Ellipsoid;
import io.github.omcoskun.converttools.geodesy.GeoPoint;
import io.github.omcoskun.converttools.geodesy.Geodesic;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.function.Supplier;

/**
 * Meridian convergence and scale of UTM and UPS
 * (contracts/test-vectors/grid-factors.csv), and the transverse Mercator
 * projection on other ellipsoids than WGS 84.
 */
public final class GridFactorsTest {
    private GridFactorsTest() {
    }

    public static void main(String[] args) throws IOException {
        Path vectors = Path.of(args.length > 0 ? args[0] : "contracts/test-vectors");
        checkVectors(vectors.resolve("grid-factors.csv"));
        checkMeaning();
        checkSameDomainAsForward();
        checkOtherEllipsoids();
        checkFixedValues();
        System.out.println("Java grid factor tests passed.");
    }

    private static void checkVectors(Path file) throws IOException {
        List<String> failures = new ArrayList<>();
        double largestConvergence = 0;
        double largestScale = 0;
        List<Map<String, String>> rows = EvidenceTest.rows(file);
        for (Map<String, String> row : rows) {
            CoordinatePoint point = new CoordinatePoint(number(row, "latitude"), number(row, "longitude"));
            GridFactors actual = row.get("zone").isEmpty()
                    ? UtmUps.gridFactors(point)
                    : UtmUps.gridFactors(point, Integer.parseInt(row.get("zone")));
            // A bearing: 180 and -180 are the same.
            double convergence = Math.abs(Math.IEEEremainder(
                    actual.convergenceDegrees() - number(row, "expected_convergence_degrees"), 360));
            double scale = Math.abs(actual.scale() - number(row, "expected_scale"));
            largestConvergence = Math.max(largestConvergence, convergence);
            largestScale = Math.max(largestScale, scale);
            if (actual.zone() != Integer.parseInt(row.get("expected_zone"))
                    || actual.north() != row.get("expected_hemisphere").equals("N")
                    || !(convergence <= number(row, "tolerance_convergence_degrees"))
                    || !(scale <= number(row, "tolerance_scale"))
                    || !(Math.abs(actual.convergenceDegrees()) <= 180)) {
                failures.add(row.get("id") + ": " + actual);
            }
        }
        check(rows.size() == 2912, "grid-factors.csv has " + rows.size() + " rows");
        check(failures.isEmpty(), failures.size() + " rows: " + failures.subList(0, Math.min(5, failures.size())));
        System.out.printf(java.util.Locale.ROOT,
                "Grid factors: %d rows, largest difference %.2e degrees, scale %.2e%n",
                rows.size(), largestConvergence, largestScale);
    }

    /**
     * The definition, without the formulas: over 100 m, the bearing in the grid
     * is the true bearing minus the convergence, and the length in the grid is
     * the distance times the scale.
     */
    private static void checkMeaning() {
        Random random = new Random(21);
        for (int index = 0; index < 2000; index++) {
            double latitude = random.nextDouble() * 179 - 89.5;
            double longitude = random.nextDouble() * 359 - 179.5;
            CoordinatePoint point = new CoordinatePoint(latitude, longitude);
            GridFactors factors = UtmUps.gridFactors(point);
            double bearing = random.nextDouble() * 360;
            double[] back = grid(factors, point, bearing + 180);
            double[] ahead = grid(factors, point, bearing);
            double east = ahead[0] - back[0];
            double north = ahead[1] - back[1];
            double gridBearing = Math.toDegrees(Math.atan2(east, north));
            double difference = Math.IEEEremainder(
                    gridBearing - (bearing - factors.convergenceDegrees()), 360);
            check(Math.abs(difference) < 1e-5, point + " bearing " + bearing + ": " + difference + " degrees");
            check(Math.abs(Math.hypot(east, north) / 200 - factors.scale()) < 1e-8,
                    point + " scale: " + Math.hypot(east, north) / 200 + " != " + factors.scale());
        }
    }

    private static double[] grid(GridFactors factors, CoordinatePoint point, double bearing) {
        GeoPoint moved = Geodesic.direct(
                new GeoPoint(point.latitude(), point.longitude()), bearing, 100).destination();
        GridCoordinate result = factors.zone() == 0
                ? UtmUps.upsForward(moved.latitude(), moved.longitude(), factors.north())
                : UtmUps.utmForward(moved.latitude(), moved.longitude(), factors.zone(), factors.north());
        return new double[]{result.easting(), result.northing()};
    }

    /** A point has factors where it has grid coordinates, else the same error. */
    private static void checkSameDomainAsForward() {
        Random random = new Random(22);
        List<CoordinatePoint> points = new ArrayList<>();
        for (int index = 0; index < 3000; index++) {
            points.add(new CoordinatePoint(random.nextDouble() * 180 - 90, random.nextDouble() * 360 - 180));
        }
        for (double latitude : new double[]{90, -90, 84, 84 + 5e-10, 84.1, -80, -80 - 5e-10, -80.1, 60, 59.9, -60,
                -59.9, 0.0, -0.0}) {
            for (double longitude : new double[]{180, -180, 0, 3, 8.9, 21, 90}) {
                points.add(new CoordinatePoint(latitude, longitude));
            }
        }
        int accepted = 0;
        int refused = 0;
        for (CoordinatePoint point : points) {
            String standard = outcome(() -> UtmUps.forward(point));
            check(outcome(() -> UtmUps.gridFactors(point)).equals(standard), point + ": not " + standard);
            for (int zone : new int[]{-1, 0, 1, 31, 32, 60, 61}) {
                String expected = zone == 0
                        ? outcome(() -> UtmUps.upsForward(point.latitude(), point.longitude()))
                        : outcome(() -> UtmUps.utmForward(point.latitude(), point.longitude(), zone));
                String actual = outcome(() -> UtmUps.gridFactors(point, zone));
                check(actual.equals(expected), point + " in zone " + zone + ": " + actual + ", not " + expected);
                if (expected.contains(" ")) {
                    accepted++;
                } else {
                    refused++;
                }
            }
        }
        check(accepted > 1000 && refused > 1000, accepted + " accepted, " + refused + " refused");
        equal(outcome(() -> UtmUps.gridFactors(new CoordinatePoint(0, 0), 61)), "INVALID_ZONE", "zone 61");
        equal(outcome(() -> UtmUps.gridFactors(new CoordinatePoint(0, 0), -1)), "INVALID_ZONE", "zone -1");
        equal(outcome(() -> UtmUps.gridFactors(new CoordinatePoint(0, 0), 0)), "OUTSIDE_UPS_DOMAIN", "UPS");
        equal(outcome(() -> UtmUps.gridFactors(new CoordinatePoint(84.5, 0), 31)), "OUTSIDE_UTM_DOMAIN", "UTM");
    }

    /** Zone and hemisphere, or the error code. */
    private static String outcome(Supplier<?> action) {
        try {
            Object result = action.get();
            return result instanceof GridCoordinate grid
                    ? grid.zone() + " " + grid.north()
                    : ((GridFactors) result).zone() + " " + ((GridFactors) result).north();
        } catch (ConvertToolsException error) {
            return error.code().name();
        }
    }

    /**
     * Reference values: GeographicLib 2.7, {@code TransverseMercatorProj -s
     * -l 3 -k 0.9999 -e a f -p 9}. An oblate, a spherical and a prolate one.
     */
    private static void checkOtherEllipsoids() {
        double[][] rows = {
                // a, 1/f, latitude, longitude, x, y, convergence, scale
                {6378388, 297, 40, 10, 597983.122254222, 4452706.347802394, 4.512837642530700, 1.004303368048846},
                {6378388, 297, -33.5, -20, -2159023.932223715, -3955119.012314461,
                        13.192769508796093, 1.057878620774095},
                {6378388, 297, 90, 25, 0, 10001288.070159549, 22, 0.9999},
                {6378388, 297, 72, 170, 445413.665536799, 11962724.158611210,
                        167.616116900994001, 1.002326054122574},
                {6371000, 0, 40, 10, 596456.963476519, 4470836.067848713, 4.512680295080581, 1.004286051249330},
                {6371000, 0, -33.5, -20, -2154140.752717847, -3971250.082169356,
                        13.185632908901377, 1.057613943778573},
                {6371000, 0, 90, 25, 0, 10006542.643670486, 22, 0.9999},
                {6400000, -150, 40, 10, 597516.195202759, 4537558.222018410, 4.512375776239463, 1.004252269015201},
                {6400000, -150, -33.5, -20, -2159211.212750913, -4030615.743690496,
                        13.171848992941104, 1.057096820883768},
                {6400000, -150, 90, 25, 0, 10085625.982173322, 22, 0.9999},
        };
        for (double[] row : rows) {
            double flattening = row[1] == 0 ? 0 : 1 / row[1];
            TransverseMercator projection = new TransverseMercator(
                    new Ellipsoid("test", row[0], flattening, row[0] * (1 - flattening)), 0.9999);
            String name = "a=" + row[0] + " 1/f=" + row[1] + " latitude=" + row[2];
            double[] xy = projection.forward(3, row[2], row[3]);
            near(xy[0], row[4], 5e-9, name + " x");
            near(xy[1], row[5], 5e-9, name + " y");
            double[] factors = projection.factors(3, row[2], row[3]);
            near(factors[0], row[6], 1e-12, name + " convergence");
            near(factors[1], row[7], 1e-14, name + " scale");
            double[] point = projection.inverse(3, xy[0], xy[1]);
            near(point[0], row[2], 1e-13, name + " latitude");
            if (row[2] != 90) {
                near(point[1], row[3], 1e-13, name + " longitude");
            }
        }
    }

    private static void checkFixedValues() {
        // On the central meridian the scale is exact and grid north is true north.
        for (double latitude : new double[]{0, 10, -45.5, 71.9}) {
            GridFactors factors = UtmUps.gridFactors(new CoordinatePoint(latitude, 33));
            equal(factors.zone(), 36, "zone");
            // equals tells 0.0 from -0.0.
            equal(factors.convergenceDegrees(), 0.0, "convergence on the central meridian");
            near(factors.scale(), 0.9996, 1e-15, "scale on the central meridian");
        }
        for (double longitude : new double[]{31, 33, 35}) {
            equal(UtmUps.gridFactors(new CoordinatePoint(0, longitude)).convergenceDegrees(), 0.0, "equator");
        }
        // In the northern hemisphere grid north leans east, east of the meridian.
        check(UtmUps.gridFactors(new CoordinatePoint(40, 35)).convergenceDegrees() > 1, "sign, north-east");
        check(UtmUps.gridFactors(new CoordinatePoint(-40, 35)).convergenceDegrees() < -1, "sign, south-east");
        // At a pole it is the longitude, as in GeographicLib.
        equal(UtmUps.gridFactors(new CoordinatePoint(90, 25)), new GridFactors(0, true, 25, 0.994), "north pole");
        equal(UtmUps.gridFactors(new CoordinatePoint(-90, 25)), new GridFactors(0, false, -25, 0.994), "south pole");
    }

    private static double number(Map<String, String> row, String column) {
        return Double.parseDouble(row.get(column));
    }

    private static void near(double actual, double expected, double tolerance, String label) {
        check(Math.abs(actual - expected) <= tolerance, label + ": " + actual + " != " + expected);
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
