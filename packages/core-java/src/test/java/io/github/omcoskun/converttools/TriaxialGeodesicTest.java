package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.geodesy.DirectResult;
import io.github.omcoskun.converttools.geodesy.Ellipsoid;
import io.github.omcoskun.converttools.geodesy.GeoPoint;
import io.github.omcoskun.converttools.geodesy.Geodesic;
import io.github.omcoskun.converttools.geodesy.GeodesicResult;
import io.github.omcoskun.converttools.geodesy.TriaxialGeodesic;
import io.github.omcoskun.converttools.geodesy.TriaxialGeodesic.Axes;
import io.github.omcoskun.converttools.geodesy.TriaxialGeodesic.Cartesian;
import io.github.omcoskun.converttools.geodesy.TriaxialGeodesic.Point;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The Java mirror of packages/core-js/test/triaxial-geodesic.test.mjs:
 * Geod3Solve vectors, symmetry and closure, finite differences of m12 and
 * M21, the oblate (a = b) and prolate (b = c) limits against the biaxial
 * solver with near-antipodal pairs, the sphere, coordinate round trips, coded
 * errors, the limits, and lines near a focus or a conjugate point.
 */
public final class TriaxialGeodesicTest {
    private static final Axes CAYLEY = new Axes(Math.sqrt(2), 1, Math.sqrt(0.5));
    private static final Axes EARTH3 = new Axes(6378172, 6378102, 6356752);
    private static final Axes MILD = new Axes(1.2, 1.1, 1);
    private static final Axes WGS84 = new Axes(6378137, 6378137, 6356752.314245179);

    private TriaxialGeodesicTest() {
    }

    public static void main(String[] args) throws IOException {
        Path vectors = Path.of(args.length > 0 ? args[0] : "contracts/test-vectors");
        inverseVectors(vectors);
        shortestVectors(vectors);
        causticVectors(vectors);
        cutLocusVectors(vectors);
        conventionVectors(vectors);
        umbilicFarVectors(vectors);
        antipodalUmbilics();
        genericNotAmbiguous();
        coincidentAndAntipodes();
        directVectors(vectors);
        directAccuracyVectors(vectors);
        symmetryAndClosure();
        finiteDifferences();
        oblateLimit();
        prolateLimit();
        sphere();
        roundTripAndZero();
        errors();
        longDirectLineIsFast();
        limits();
        overflowIsRejected();
        extremeAxes();
        oppositePoles();
        shortLinesNotAmbiguous();
        nearConjugate();
        pastTheCutLocusEnd();
        offTheOppositeLatitude();
        missedTwins();
        umbilicToNearOpposite();
        System.out.println("Java triaxial geodesic tests passed.");
    }

    private static void check(boolean condition, String message) {
        if (!condition) {
            throw new AssertionError(message);
        }
    }

    private static List<Map<String, String>> read(Path dir, String name) throws IOException {
        List<String> lines = Files.readAllLines(dir.resolve(name), StandardCharsets.UTF_8);
        String[] keys = lines.get(0).split(",");
        List<Map<String, String>> rows = new ArrayList<>();
        for (String line : lines.subList(1, lines.size())) {
            if (line.isEmpty()) {
                continue;
            }
            String[] values = line.split(",", -1);
            Map<String, String> row = new HashMap<>();
            for (int i = 0; i < keys.length; i++) {
                row.put(keys[i], values[i]);
            }
            rows.add(row);
        }
        return rows;
    }

    private static double num(Map<String, String> row, String key) {
        return Double.parseDouble(row.get(key));
    }

    /** Absolute difference of two headings in radians. */
    private static double headingDifference(double x, double y) {
        double degrees = (((x - y) % 360) + 540) % 360 - 180;
        return Math.toRadians(Math.abs(degrees));
    }

    private static double distance(Cartesian p, Cartesian q) {
        return Math.sqrt((p.x() - q.x()) * (p.x() - q.x()) + (p.y() - q.y()) * (p.y() - q.y())
                + (p.z() - q.z()) * (p.z() - q.z()));
    }

    private static List<Point> pointsOn(int count, long seed) {
        long[] state = {seed};
        List<Point> points = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            state[0] = state[0] * 48271 % 2147483647;
            double u = state[0] / 2147483647.0;
            state[0] = state[0] * 48271 % 2147483647;
            double v = state[0] / 2147483647.0;
            points.add(new Point(Math.toDegrees(Math.asin(2 * u - 1)), 360 * v - 180));
        }
        return points;
    }

    private static void inverseVectors(Path dir) throws IOException {
        List<Map<String, String>> rows = read(dir, "triaxial-inverse.csv");
        check(rows.size() == 70, "triaxial-inverse.csv rows " + rows.size());
        double worst = 0;
        for (Map<String, String> row : rows) {
            Axes axes = new Axes(num(row, "a"), num(row, "b"), num(row, "c"));
            TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(
                    new Point(num(row, "bet1"), num(row, "omg1")), new Point(num(row, "bet2"), num(row, "omg2")), axes);
            double tolerance = num(row, "tolerance");
            double m12 = Math.abs(result.reducedLength());
            double ds = Math.abs(result.distance() - num(row, "expected_s12"));
            worst = Math.max(worst, ds / axes.b());
            check(ds <= tolerance, row.get("id") + ": distance " + result.distance());
            check(headingDifference(result.initialAzimuthDegrees(), num(row, "expected_alp1")) * m12 <= tolerance,
                    row.get("id") + ": alp1");
            check(headingDifference(result.finalAzimuthDegrees(), num(row, "expected_alp2")) * m12 <= tolerance,
                    row.get("id") + ": alp2");
        }
        System.out.printf(Locale.ROOT, "triaxial-inverse.csv distance: max %.3e b over %d rows%n", worst, rows.size());
    }

    private static void shortestVectors(Path dir) throws IOException {
        List<Map<String, String>> rows = read(dir, "triaxial-shortest.csv");
        check(rows.size() >= 3, "triaxial-shortest.csv rows " + rows.size());
        for (Map<String, String> row : rows) {
            Axes axes = new Axes(num(row, "a"), num(row, "b"), num(row, "c"));
            TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(
                    new Point(num(row, "bet1"), num(row, "omg1")), new Point(num(row, "bet2"), num(row, "omg2")), axes);
            check(result.distance() - num(row, "expected_s12") <= 1e-13,
                    row.get("id") + ": distance " + result.distance());
        }
    }

    private static void causticVectors(Path dir) throws IOException {
        List<Map<String, String>> rows = read(dir, "triaxial-caustic.csv");
        check(rows.size() == 16, "triaxial-caustic.csv rows " + rows.size());
        for (Map<String, String> row : rows) {
            Axes axes = new Axes(num(row, "a"), num(row, "b"), num(row, "c"));
            TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(
                    new Point(num(row, "bet1"), num(row, "omg1")), new Point(num(row, "bet2"), num(row, "omg2")), axes);
            double tolerance = num(row, "tolerance");
            double m12 = Math.abs(result.reducedLength());
            check(Math.abs(result.distance() - num(row, "expected_s12")) <= tolerance,
                    row.get("id") + ": distance " + result.distance());
            check(headingDifference(result.initialAzimuthDegrees(), num(row, "expected_alp1")) * m12 <= tolerance,
                    row.get("id") + ": alp1");
            check(headingDifference(result.finalAzimuthDegrees(), num(row, "expected_alp2")) * m12 <= tolerance,
                    row.get("id") + ": alp2");
        }
    }

    private static void cutLocusVectors(Path dir) throws IOException {
        List<Map<String, String>> rows = read(dir, "triaxial-cut-locus.csv");
        check(rows.size() == 32, "triaxial-cut-locus.csv rows " + rows.size());
        for (Map<String, String> row : rows) {
            Axes axes = new Axes(num(row, "a"), num(row, "b"), num(row, "c"));
            TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(
                    new Point(num(row, "bet1"), num(row, "omg1")), new Point(num(row, "bet2"), num(row, "omg2")), axes);
            double tolerance = num(row, "tolerance");
            double m12 = Math.abs(result.reducedLength());
            double alp1 = num(row, "expected_alp1");
            double alp2 = num(row, "expected_alp2");
            check(Math.abs(result.distance() - num(row, "expected_s12")) <= tolerance,
                    row.get("id") + ": distance " + result.distance());
            // The other shortest line leaves with heading 180 - alp1.
            boolean same = headingDifference(result.initialAzimuthDegrees(), alp1) * m12 <= tolerance
                    && headingDifference(result.finalAzimuthDegrees(), alp2) * m12 <= tolerance;
            boolean mirror = headingDifference(result.initialAzimuthDegrees(), 180 - alp1) * m12 <= tolerance
                    && headingDifference(result.finalAzimuthDegrees(), 180 - alp2) * m12 <= tolerance;
            check(same || mirror, row.get("id") + ": alp1 " + result.initialAzimuthDegrees());
            check(result.ambiguous(), row.get("id") + ": ambiguous");
        }
    }

    private static void conventionVectors(Path dir) throws IOException {
        List<Map<String, String>> rows = read(dir, "triaxial-conventions.csv");
        double degree = Math.toRadians(1e-7);
        for (Map<String, String> row : rows) {
            Axes axes = new Axes(num(row, "a"), num(row, "b"), num(row, "c"));
            TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(
                    new Point(num(row, "bet1"), num(row, "omg1")), new Point(num(row, "bet2"), num(row, "omg2")), axes);
            check(Math.abs(result.distance() - num(row, "expected_s12")) <= 1e-13 * axes.b(),
                    row.get("id") + ": distance " + result.distance() + " " + row.get("expected_s12"));
            check(headingDifference(result.initialAzimuthDegrees(), num(row, "expected_alp1")) <= degree,
                    row.get("id") + ": alp1 " + result.initialAzimuthDegrees() + " " + row.get("expected_alp1"));
            check(headingDifference(result.finalAzimuthDegrees(), num(row, "expected_alp2")) <= degree,
                    row.get("id") + ": alp2 " + result.finalAzimuthDegrees() + " " + row.get("expected_alp2"));
            check(result.ambiguous() == row.get("ambiguous").equals("1"), row.get("id") + ": ambiguous");
        }
    }

    private static void umbilicFarVectors(Path dir) throws IOException {
        List<Map<String, String>> rows = read(dir, "triaxial-umbilic-far.csv");
        double worst = 0;
        for (Map<String, String> row : rows) {
            Axes axes = new Axes(num(row, "a"), num(row, "b"), num(row, "c"));
            TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(
                    new Point(num(row, "bet1"), num(row, "omg1")), new Point(num(row, "bet2"), num(row, "omg2")), axes);
            worst = Math.max(worst, Math.abs(result.distance() - num(row, "expected_s12")));
            check(Math.abs(result.distance() - num(row, "expected_s12")) <= 5e-14,
                    row.get("id") + ": distance " + result.distance() + " " + row.get("expected_s12"));
        }
        System.out.printf(Locale.ROOT, "triaxial-umbilic-far.csv distance: max %.3e b over %d rows%n", worst, rows.size());
    }

    private static void antipodalUmbilics() {
        Point[][] pairs = {{new Point(90, 0), new Point(-90, 180)}, {new Point(-90, 180), new Point(90, 0)}};
        for (Point[] pair : pairs) {
            TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(pair[0], pair[1], CAYLEY);
            check(result.ambiguous(), pair[0] + ": ambiguous");
            TriaxialGeodesic.DirectResult reached = TriaxialGeodesic.direct(
                    pair[0], result.initialAzimuthDegrees(), result.distance(), CAYLEY);
            check(distance(TriaxialGeodesic.toCartesian(new Point(reached.beta(), reached.omega()), CAYLEY),
                    TriaxialGeodesic.toCartesian(pair[1], CAYLEY)) <= 1e-12, pair[0] + ": closure");
        }
    }

    private static void genericNotAmbiguous() {
        TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(new Point(30, 40), new Point(-20, 100), CAYLEY);
        check(!result.ambiguous(), "generic pair reported as ambiguous");
    }

    private static void coincidentAndAntipodes() {
        TriaxialGeodesic.InverseResult same = TriaxialGeodesic.inverse(new Point(30, 40), new Point(30, 40), CAYLEY);
        check(same.distance() == 0, "coincident distance " + same.distance());
        TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(
                new Point(30, 40), new Point(-30, -140), CAYLEY);
        TriaxialGeodesic.DirectResult end = TriaxialGeodesic.direct(
                new Point(30, 40), result.initialAzimuthDegrees(), result.distance(), CAYLEY);
        check(distance(TriaxialGeodesic.toCartesian(new Point(end.beta(), end.omega()), CAYLEY),
                TriaxialGeodesic.toCartesian(new Point(-30, -140), CAYLEY)) <= 1e-12, "antipode closure");
    }

    private static void directVectors(Path dir) throws IOException {
        List<Map<String, String>> rows = read(dir, "triaxial-direct.csv");
        check(rows.size() == 80, "triaxial-direct.csv rows " + rows.size());
        double worst = 0;
        for (Map<String, String> row : rows) {
            Axes axes = new Axes(num(row, "a"), num(row, "b"), num(row, "c"));
            TriaxialGeodesic.DirectResult result = TriaxialGeodesic.direct(
                    new Point(num(row, "bet1"), num(row, "omg1")), num(row, "alp1"), num(row, "s12"), axes);
            double tolerance = num(row, "tolerance");
            Cartesian reached = TriaxialGeodesic.toCartesian(new Point(result.beta(), result.omega()), axes);
            Cartesian expected = TriaxialGeodesic.toCartesian(
                    new Point(num(row, "expected_bet2"), num(row, "expected_omg2")), axes);
            double miss = distance(reached, expected);
            worst = Math.max(worst, miss / axes.b());
            check(miss <= tolerance, row.get("id") + ": position");
            check(headingDifference(result.finalAzimuthDegrees(), num(row, "expected_alp2")) * axes.b() <= tolerance,
                    row.get("id") + ": alp2");
        }
        System.out.printf(Locale.ROOT, "triaxial-direct.csv position: max %.3e b over %d rows%n", worst, rows.size());
    }

    private static void directAccuracyVectors(Path dir) throws IOException {
        List<Map<String, String>> rows = read(dir, "triaxial-direct-accuracy.csv");
        check(rows.size() == 500, "triaxial-direct-accuracy.csv rows " + rows.size());
        double worst = 0;
        String worstId = "";
        for (Map<String, String> row : rows) {
            Axes axes = new Axes(num(row, "a"), num(row, "b"), num(row, "c"));
            TriaxialGeodesic.DirectResult result = TriaxialGeodesic.direct(
                    new Point(num(row, "bet1"), num(row, "omg1")), num(row, "alp1"), num(row, "s12"), axes);
            Cartesian reached = TriaxialGeodesic.toCartesian(new Point(result.beta(), result.omega()), axes);
            Cartesian expected = TriaxialGeodesic.toCartesian(
                    new Point(num(row, "expected_bet2"), num(row, "expected_omg2")), axes);
            double miss = distance(reached, expected);
            if (miss > worst) {
                worst = miss;
                worstId = row.get("id");
            }
        }
        check(worst <= 5e-14, "direct position: max " + worst + " at " + worstId + " over " + rows.size() + " rows");
        System.out.printf(Locale.ROOT, "triaxial-direct-accuracy.csv position: max %.3e b over %d rows%n",
                worst, rows.size());
    }

    private static void symmetryAndClosure() {
        for (Axes axes : List.of(CAYLEY, EARTH3, MILD)) {
            List<Point> points = pointsOn(8, 1234);
            for (int i = 0; i + 1 < points.size(); i += 2) {
                Point p = points.get(i);
                Point q = points.get(i + 1);
                TriaxialGeodesic.InverseResult forward = TriaxialGeodesic.inverse(p, q, axes);
                TriaxialGeodesic.InverseResult backward = TriaxialGeodesic.inverse(q, p, axes);
                double scale = axes.b();
                check(Math.abs(forward.distance() - backward.distance()) <= 1e-13 * scale, "distance symmetry");
                check(Math.abs(forward.reducedLength() - backward.reducedLength()) <= 1e-12 * scale, "m12 symmetry");
                check(Math.abs(forward.geodesicScale12() - backward.geodesicScale21()) <= 1e-12, "M12 = reversed M21");
                check(Math.abs(forward.geodesicScale21() - backward.geodesicScale12()) <= 1e-12, "M21 = reversed M12");
                TriaxialGeodesic.DirectResult end = TriaxialGeodesic.direct(
                        p, forward.initialAzimuthDegrees(), forward.distance(), axes);
                check(distance(TriaxialGeodesic.toCartesian(new Point(end.beta(), end.omega()), axes),
                        TriaxialGeodesic.toCartesian(q, axes)) <= 1e-13 * scale, "closure");
                check(headingDifference(end.finalAzimuthDegrees(), forward.finalAzimuthDegrees()) <= 1e-12,
                        "final heading");
            }
        }
    }

    private static void finiteDifferences() {
        double[][] lines = {{12, -40, 63, 1.3}, {-50, 100, 200, 2.6}, {89, 3, 300, 0.7}};
        for (Axes axes : List.of(CAYLEY, EARTH3, MILD)) {
            double scale = axes.b();
            for (double[] line : lines) {
                Point start = new Point(line[0], line[1]);
                double azimuth = line[2];
                double s = line[3] * scale;
                TriaxialGeodesic.DirectResult centre = TriaxialGeodesic.direct(start, azimuth, s, axes);
                double h = 1e-4;
                TriaxialGeodesic.DirectResult plus = TriaxialGeodesic.direct(start, azimuth + h, s, axes);
                TriaxialGeodesic.DirectResult minus = TriaxialGeodesic.direct(start, azimuth - h, s, axes);
                double spread = distance(TriaxialGeodesic.toCartesian(new Point(plus.beta(), plus.omega()), axes),
                        TriaxialGeodesic.toCartesian(new Point(minus.beta(), minus.omega()), axes))
                        / Math.toRadians(2 * h);
                check(Math.abs(spread - Math.abs(centre.reducedLength())) <= 1e-6 * scale,
                        "m12 " + spread + " " + centre.reducedLength());
                double ds = 1e-4 * scale;
                double longer = TriaxialGeodesic.direct(start, azimuth, s + ds, axes).reducedLength();
                double shorter = TriaxialGeodesic.direct(start, azimuth, s - ds, axes).reducedLength();
                check(Math.abs((longer - shorter) / (2 * ds) - centre.geodesicScale21()) <= 1e-7, "M21 = dm12/ds");
            }
            TriaxialGeodesic.InverseResult shortLine = TriaxialGeodesic.inverse(
                    new Point(20, 30), new Point(20.01, 30.01), axes);
            check(Math.abs(shortLine.reducedLength() / shortLine.distance() - 1) <= 1e-3, "m12 ~ s12 for short lines");
            check(Math.abs(shortLine.geodesicScale12() - 1) <= 1e-3 && Math.abs(shortLine.geodesicScale21() - 1) <= 1e-3,
                    "M ~ 1 for short lines");
        }
    }

    private static double wrap(double degrees) {
        return (((degrees + 180) % 360) + 360) % 360 - 180;
    }

    /** Random pairs and near-antipodal pairs (offsets of a few tenths of a degree). */
    private static List<Point[]> biaxialPairs() {
        List<Point[]> pairs = new ArrayList<>();
        List<Point> points = pointsOn(10, 99);
        for (int i = 0; i + 1 < points.size(); i += 2) {
            pairs.add(new Point[] {points.get(i), points.get(i + 1)});
        }
        List<Point> starts = pointsOn(4, 5);
        for (int k = 0; k < starts.size(); k++) {
            Point p = starts.get(k);
            Point near = new Point(Math.max(-89, Math.min(89, -p.beta() + 0.3 - 0.2 * k)),
                    wrap(p.omega() + 180 - 0.7 + 0.4 * k));
            pairs.add(new Point[] {p, near});
        }
        return pairs;
    }

    /** Maps a triaxial point to the biaxial one and gives the azimuth turn there. */
    private interface Limit {
        GeoPoint geographic(Point point);

        double turn(Point point);
    }

    private static void compareWithBiaxial(Axes axes, Ellipsoid biaxial, Limit limit, List<Point[]> pairs) {
        // The integrator's accuracy is about 5e-14 of the axes.
        double length = 1e-13 * axes.a();
        for (Point[] pair : pairs) {
            Point p = pair[0];
            Point q = pair[1];
            String label = p + " " + q;
            TriaxialGeodesic.InverseResult tri = TriaxialGeodesic.inverse(p, q, axes);
            GeodesicResult bi = Geodesic.inverse(limit.geographic(p), limit.geographic(q), biaxial);
            double m12 = Math.abs(bi.reducedLengthMetres());
            check(Math.abs(tri.distance() - bi.distanceMetres()) <= length, "distance " + label);
            check(headingDifference(tri.initialAzimuthDegrees() + limit.turn(p), bi.initialBearingDegrees()) * m12
                    <= length, "azimuth 1 " + label);
            check(headingDifference(tri.finalAzimuthDegrees() + limit.turn(q), bi.finalBearingDegrees()) * m12
                    <= length, "azimuth 2 " + label);
            check(Math.abs(tri.reducedLength() - bi.reducedLengthMetres()) <= length, "m12 " + label);
            check(Math.abs(tri.geodesicScale12() - bi.geodesicScale12()) <= 1e-13, "M12 " + label);
            check(Math.abs(tri.geodesicScale21() - bi.geodesicScale21()) <= 1e-13, "M21 " + label);
            TriaxialGeodesic.DirectResult direct = TriaxialGeodesic.direct(p, 37, 15e6, axes);
            DirectResult reference = Geodesic.direct(limit.geographic(p), 37 + limit.turn(p), 15e6, biaxial);
            check(Math.abs(direct.reducedLength() - reference.reducedLengthMetres()) <= length, "direct m12 " + label);
            check(Math.abs(direct.geodesicScale12() - reference.geodesicScale12()) <= 1e-13, "direct M12 " + label);
            check(Math.abs(direct.geodesicScale21() - reference.geodesicScale21()) <= 1e-13, "direct M21 " + label);
        }
    }

    /** a = b: beta is the parametric latitude (tan(phi) = (a/c) tan(beta)), omega the longitude. */
    private static void oblateLimit() {
        double a = 6378137;
        double c = 6356752.314245;
        compareWithBiaxial(new Axes(a, a, c), new Ellipsoid("OBLATE", a, (a - c) / a, c), new Limit() {
            @Override
            public GeoPoint geographic(Point point) {
                return new GeoPoint(Math.toDegrees(Math.atan(a / c * Math.tan(Math.toRadians(point.beta())))),
                        point.omega());
            }

            @Override
            public double turn(Point point) {
                return 0;
            }
        }, biaxialPairs());
    }

    /**
     * b = c: the symmetry axis is X, 90 - |omega| is the parametric latitude
     * (tan(phi) = (b/a) tan(psi)), the longitude is beta for omega &gt; 0 and
     * 180 - beta for omega &lt; 0, and the biaxial azimuth is the heading plus
     * 90 degrees (omega &gt; 0) or minus 90 degrees (omega &lt; 0).
     */
    private static void prolateLimit() {
        double a = 6420000;
        double b = 6378137;
        List<Point[]> pairs = new ArrayList<>();
        for (Point[] pair : biaxialPairs()) {
            Point[] moved = new Point[2];
            for (int k = 0; k < 2; k++) {
                double omega = pair[k].omega();
                moved[k] = new Point(pair[k].beta(), Math.abs(omega) < 1 || Math.abs(omega) > 179 ? omega + 2 : omega);
            }
            pairs.add(moved);
        }
        compareWithBiaxial(new Axes(a, b, b), new Ellipsoid("PROLATE", b, (b - a) / b, a), new Limit() {
            @Override
            public GeoPoint geographic(Point point) {
                return new GeoPoint(
                        Math.toDegrees(Math.atan(b / a * Math.tan(Math.toRadians(90 - Math.abs(point.omega()))))),
                        wrap(point.omega() > 0 ? point.beta() : 180 - point.beta()));
            }

            @Override
            public double turn(Point point) {
                return point.omega() > 0 ? 90 : -90;
            }
        }, pairs);
    }

    private static void sphere() {
        double radius = 2;
        Axes axes = new Axes(radius, radius, radius);
        Point[][] pairs = {
            {new Point(10, 20), new Point(-35, 140)},
            {new Point(0, 0), new Point(0, 179)},
            {new Point(60, -170), new Point(61, 170)},
        };
        for (Point[] pair : pairs) {
            double[] u = unit(pair[0]);
            double[] v = unit(pair[1]);
            double[] w = {u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]};
            double sigma = Math.atan2(Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2]),
                    u[0] * v[0] + u[1] * v[1] + u[2] * v[2]);
            TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(pair[0], pair[1], axes);
            check(Math.abs(result.distance() - radius * sigma) <= 1e-13 * radius, "sphere distance");
            check(Math.abs(result.reducedLength() - radius * Math.sin(sigma)) <= 1e-13 * radius, "sphere m12");
            check(Math.abs(result.geodesicScale12() - Math.cos(sigma)) <= 1e-13, "sphere M12");
            check(Math.abs(result.geodesicScale21() - Math.cos(sigma)) <= 1e-13, "sphere M21");
        }
    }

    private static double[] unit(Point point) {
        double b = Math.toRadians(point.beta());
        double w = Math.toRadians(point.omega());
        return new double[] {Math.cos(b) * Math.cos(w), Math.cos(b) * Math.sin(w), Math.sin(b)};
    }

    private static void roundTripAndZero() {
        for (Point point : pointsOn(20, 7)) {
            Point back = TriaxialGeodesic.fromCartesian(TriaxialGeodesic.toCartesian(point, CAYLEY), CAYLEY);
            check(Math.abs(back.beta() - point.beta()) <= 1e-12 && Math.abs(back.omega() - point.omega()) <= 1e-12,
                    "round trip");
        }
        Cartesian R = TriaxialGeodesic.toCartesian(new Point(30, 40), CAYLEY);
        Point scaled = TriaxialGeodesic.fromCartesian(new Cartesian(3 * R.x(), 3 * R.y(), 3 * R.z()), CAYLEY);
        check(Math.abs(scaled.beta() - 30) <= 1e-12 && Math.abs(scaled.omega() - 40) <= 1e-12, "scaled point");
        TriaxialGeodesic.InverseResult same = TriaxialGeodesic.inverse(new Point(30, 40), new Point(30, 40), CAYLEY);
        check(same.equals(new TriaxialGeodesic.InverseResult(0, null, null, 0, 1, 1, false)), "coincident " + same);
        TriaxialGeodesic.DirectResult still = TriaxialGeodesic.direct(new Point(30, 40), 25, 0, CAYLEY);
        check(Math.abs(still.beta() - 30) <= 1e-13 && Math.abs(still.omega() - 40) <= 1e-13, "zero distance");
        check(Math.abs(still.finalAzimuthDegrees() - 25) <= 1e-12, "zero distance heading");
        check(still.reducedLength() == 0, "zero distance m12");
    }

    private static void expect(Runnable action, ErrorCode code) {
        try {
            action.run();
        } catch (ConvertToolsException error) {
            check(error.code() == code, "expected " + code + ", got " + error.code());
            return;
        }
        throw new AssertionError("expected " + code);
    }

    private static void errors() {
        expect(() -> new Axes(1, 2, 1), ErrorCode.INVALID_ARGUMENT);
        expect(() -> new Axes(1, 1, 0), ErrorCode.INVALID_ARGUMENT);
        expect(() -> new Axes(Double.NaN, 1, 1), ErrorCode.INVALID_ARGUMENT);
        expect(() -> new Point(91, 0), ErrorCode.LATITUDE_OUT_OF_RANGE);
        expect(() -> new Point(0, 181), ErrorCode.LONGITUDE_OUT_OF_RANGE);
        expect(() -> TriaxialGeodesic.direct(new Point(0, 0), 10, -1, CAYLEY), ErrorCode.INVALID_ARGUMENT);
        expect(() -> TriaxialGeodesic.direct(new Point(0, 0), Double.NaN, 1, CAYLEY), ErrorCode.INVALID_NUMBER);
        expect(() -> TriaxialGeodesic.fromCartesian(new Cartesian(0, 0, 0), CAYLEY), ErrorCode.INVALID_ARGUMENT);
    }

    /**
     * 100 axis units is 16 laps of the Cayley ellipsoid, where m12 grows past
     * 60; an absolute step tolerance there split every step 4096 times.
     */
    private static void longDirectLineIsFast() {
        long started = System.nanoTime();
        TriaxialGeodesic.DirectResult end = TriaxialGeodesic.direct(new Point(40, 30), 45, 100, CAYLEY);
        double elapsed = (System.nanoTime() - started) / 1e6;
        check(elapsed < 1000, "long Cayley direct took " + elapsed + " ms");
        check(Math.abs(end.beta() - -60.252705166) < 1e-6, "long Cayley direct beta " + end.beta());
        check(Math.abs(end.omega() - -69.006025734) < 1e-6, "long Cayley direct omega " + end.omega());
        System.out.println("ok long direct line (" + Math.round(elapsed) + " ms)");
    }

    /** a/c up to 10 and direct lines up to 20000 integration steps of 0.4 c²/a. */
    private static void limits() {
        Point start = new Point(40, 30);
        check(Double.isFinite(TriaxialGeodesic.direct(start, 45, 2800, CAYLEY).beta()), "Cayley 2800");
        expect(() -> TriaxialGeodesic.direct(start, 45, 2900, CAYLEY), ErrorCode.INPUT_LIMIT_EXCEEDED);
        check(Double.isFinite(TriaxialGeodesic.direct(start, 45, 5e10, EARTH3).beta()), "Earth 5e10");
        expect(() -> TriaxialGeodesic.direct(start, 45, 5.1e10, EARTH3), ErrorCode.INPUT_LIMIT_EXCEEDED);
        Point p1 = new Point(10, 20);
        Point p2 = new Point(-30, 150);
        check(TriaxialGeodesic.inverse(p1, p2, new Axes(10, 5, 1)).distance() > 0, "a/c = 10");
        expect(() -> TriaxialGeodesic.inverse(p1, p2, new Axes(10.01, 5, 1)), ErrorCode.INPUT_LIMIT_EXCEEDED);
        expect(() -> TriaxialGeodesic.direct(new Point(0, 0), 45, 1, new Axes(10.01, 5, 1)),
                ErrorCode.INPUT_LIMIT_EXCEEDED);
        // The Cartesian conversions do not integrate and keep any shape.
        check(Double.isFinite(TriaxialGeodesic.toCartesian(p1, new Axes(1e6, 1, 1)).x()), "Cartesian any shape");
        System.out.println("ok limits");
    }

    /**
     * The middle ellipse y = 0 is unstable: m12 grows about 10^13.6 times per
     * 100 units and passes 1.8e308 near s = 2253, well inside the step limit.
     */
    private static void overflowIsRejected() {
        TriaxialGeodesic.DirectResult longest = TriaxialGeodesic.direct(new Point(0, 0), 0, 2200, CAYLEY);
        check(longest.reducedLength() == 1.3291750985303744e300, "s = 2200 m12 " + longest.reducedLength());
        check(longest.geodesicScale12() == -1.87973745111026e300, "s = 2200 M12 " + longest.geodesicScale12());
        check(longest.geodesicScale21() == 3.2234683414089744e300, "s = 2200 M21 " + longest.geodesicScale21());
        check(Double.isFinite(TriaxialGeodesic.direct(new Point(0, 0), 0, 2252, CAYLEY).reducedLength()), "s = 2252");
        long started = System.nanoTime();
        for (double s : new double[] {2262, 2828}) {
            expect(() -> TriaxialGeodesic.direct(new Point(0, 0), 0, s, CAYLEY), ErrorCode.INPUT_LIMIT_EXCEEDED);
            expect(() -> TriaxialGeodesic.direct(new Point(90, 0), 90, s, CAYLEY), ErrorCode.INPUT_LIMIT_EXCEEDED);
        }
        double elapsed = (System.nanoTime() - started) / 1e6;
        check(elapsed < 8000, "four overflowing lines took " + elapsed + " ms");
        // m12 is still finite in units of b here, but not in the unit of the axes.
        Axes large = new Axes(Math.sqrt(2) * 1e10, 1e10, Math.sqrt(0.5) * 1e10);
        expect(() -> TriaxialGeodesic.direct(new Point(0, 0), 0, 2252e10, large), ErrorCode.INPUT_LIMIT_EXCEEDED);
        System.out.println("ok overflow (" + Math.round(elapsed) + " ms)");
    }

    /** Very large and very small semiaxes keep their shape; a power of two scales without rounding. */
    private static void extremeAxes() {
        Point p = new Point(30, 40);
        Point q = new Point(-20, 100);
        Axes unit = new Axes(3, 2, 1);
        Cartesian position = TriaxialGeodesic.toCartesian(p, unit);
        double length = TriaxialGeodesic.inverse(p, q, unit).distance();
        TriaxialGeodesic.DirectResult end = TriaxialGeodesic.direct(p, 50, 2, unit);
        for (double scale : new double[] {0x1p-700, 0x1p-330, 0x1p330, 0x1p700}) {
            Axes axes = new Axes(3 * scale, 2 * scale, scale);
            Cartesian scaled = TriaxialGeodesic.toCartesian(p, axes);
            check(new Cartesian(scaled.x() / scale, scaled.y() / scale, scaled.z() / scale).equals(position),
                    "position at " + scale);
            check(TriaxialGeodesic.inverse(p, q, axes).distance() / scale == length, "inverse at " + scale);
            TriaxialGeodesic.DirectResult direct = TriaxialGeodesic.direct(p, 50, 2 * scale, axes);
            check(direct.beta() == end.beta() && direct.omega() == end.omega()
                    && direct.reducedLength() / scale == end.reducedLength(), "direct at " + scale);
        }
        expect(() -> TriaxialGeodesic.inverse(new Point(0, 0), new Point(0, 170), new Axes(1.7e308, 1.7e308, 1.7e308)),
                ErrorCode.INPUT_LIMIT_EXCEEDED);
    }

    /**
     * Every heading (or a whole range of them) gives a shortest line between
     * opposite poles; the search used to pair hundreds of equal lines.
     */
    private static void oppositePoles() {
        Axes[] shapes = {new Axes(1, 1, 1), new Axes(6371000, 6371000, 6371000), WGS84};
        Point[][] pairs = {
            {new Point(30, 40), new Point(-30, -140)},
            {new Point(30, 40), new Point(-29.999999999943, -140)},
            {new Point(90, 0), new Point(-90, 0)},
        };
        double[] distances = {Math.PI, 6371000 * (Math.PI - Math.toRadians(57e-12)), 20003931.458625447};
        for (int i = 0; i < shapes.length; i++) {
            Axes axes = shapes[i];
            long started = System.nanoTime();
            TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(pairs[i][0], pairs[i][1], axes);
            double elapsed = (System.nanoTime() - started) / 1e6;
            String label = axes + " " + pairs[i][0] + " " + pairs[i][1];
            check(elapsed < 5000, label + ": " + elapsed + " ms");
            check(Math.abs(result.distance() - distances[i]) <= 1e-13 * axes.a(), label + ": " + result.distance());
            check(result.ambiguous(), label + ": ambiguous");
            TriaxialGeodesic.DirectResult reached = TriaxialGeodesic.direct(
                    pairs[i][0], result.initialAzimuthDegrees(), result.distance(), axes);
            check(distance(TriaxialGeodesic.toCartesian(new Point(reached.beta(), reached.omega()), axes),
                    TriaxialGeodesic.toCartesian(pairs[i][1], axes)) <= 1e-12 * axes.a(), label + ": closure");
        }
    }

    /** Lines from 10 um to 100 m have one shortest geodesic, wherever they start. */
    private static void shortLinesNotAmbiguous() {
        double earth = 6378137;
        Axes[] shapes = {EARTH3, CAYLEY, WGS84, new Axes(6371000, 6371000, 6371000)};
        long state = 2024;
        for (Axes axes : shapes) {
            for (int decade = -5; decade < 2; decade++) {
                for (int i = 0; i < 40; i++) {
                    double[] random = new double[4];
                    for (int k = 0; k < 4; k++) {
                        state = state * 48271 % 2147483647L;
                        random[k] = state / 2147483647.0;
                    }
                    double length = Math.pow(10, decade + random[0]) * axes.b() / earth;
                    // Every fourth start is on the ellipse beta = 0 and heads
                    // along it, where a line has a mirror image; every eighth
                    // is an umbilic or pole.
                    boolean onEllipse = i % 4 == 1;
                    double omega = 360 * random[2] - 180;
                    Point start = onEllipse ? new Point(0, omega)
                            : i % 8 == 3 ? new Point(90, 0)
                            : new Point(Math.toDegrees(Math.asin(2 * random[1] - 1)), omega);
                    TriaxialGeodesic.DirectResult reached = TriaxialGeodesic.direct(
                            start, onEllipse ? 90 : 360 * random[3], length, axes);
                    Point end = new Point(onEllipse ? 0 : reached.beta(), reached.omega());
                    TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(start, end, axes);
                    String label = axes + " " + start + " " + end + ": " + result.distance();
                    check(Math.abs(result.distance() - length) <= 1e-13 * axes.a(), label + " for " + length);
                    check(!result.ambiguous(), label + " ambiguous");
                }
            }
        }
    }

    /**
     * The heading of a line that ends close to a conjugate point is known only
     * to about 1e-14 / m12, so two Newton runs on one line differ by more than
     * 1e-6 degrees; that is not an ambiguity. Just past the conjugate point
     * there are two shortest lines.
     */
    private static void nearConjugate() {
        for (double metres : new double[] {1e-3, 0.1, 10}) {
            Point end = new Point(-90 + Math.toDegrees(metres / 6378137), 17);
            check(!TriaxialGeodesic.inverse(new Point(90, 0), end, WGS84).ambiguous(),
                    metres + " m from the opposite pole: ambiguous");
        }
        // The conjugate point of the heading 90 line from (32, 50), an end of
        // the cut locus beta = -32.
        double omega = 179.465464930184;
        for (double offset : new double[] {1e-8, 1e-7, 1e-5, 1e-3}) {
            for (int sign : new int[] {-1, 1}) {
                Point end = new Point(-32, omega + sign * Math.toDegrees(offset));
                check(TriaxialGeodesic.inverse(new Point(32, 50), end, CAYLEY).ambiguous() == (sign > 0),
                        sign * offset + " rad past the conjugate point: ambiguous");
            }
        }
    }

    /**
     * The heading 90 line from (beta, omega) meets its conjugate point at
     * beta2 = -beta and the omega2 below. Past it two lines of one length leave
     * on both sides of a longer middle one; before it the line is the only
     * shortest one.
     */
    private static void pastTheCutLocusEnd() {
        Axes three = new Axes(3, 2, 1);
        Axes prolate = new Axes(1.2, 1, 1);
        Object[][] rows = {
                {WGS84, 0.0, 15.0, -165.603505919655},
                {WGS84, 30.0, 60.0, -120.522541636299},
                {WGS84, -45.0, 40.0, -140.426563904719},
                {EARTH3, 0.0, -160.0, 19.397247218052},
                {EARTH3, 5.0, -100.0, 79.397858805026},
                {EARTH3, 70.0, 15.0, -165.206137677428},
                {three, 30.0, 60.0, 162.301037809645},
                {three, 70.0, -160.0, -7.104654921974},
                {CAYLEY, 0.0, 40.0, 166.491579195647},
                {CAYLEY, 70.0, 15.0, 177.837902429948},
                {prolate, 0.0, 15.0, -167.145270719447},
                {prolate, -45.0, 40.0, -151.065723487096},
        };
        for (Object[] row : rows) {
            Axes axes = (Axes) row[0];
            double beta = (Double) row[1];
            for (double offset : new double[] {-1e-6, -1e-8, 1e-8, 1e-6, 3e-5}) {
                Point first = new Point(beta, (Double) row[2]);
                Point second = new Point(-beta, (Double) row[3] + Math.toDegrees(offset));
                for (List<Point> pair : List.of(List.of(first, second), List.of(second, first))) {
                    TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(pair.get(0), pair.get(1), axes);
                    check(result.ambiguous() == offset > 0, axes + " " + pair + ": ambiguous");
                    check(result.reducedLength() > -1e-9 * axes.b(), axes + " " + pair + ": past its conjugate point");
                }
            }
        }
    }

    /**
     * Lengths from GeodSolve -E and Geod3Solve (CAYLEY). The solver used to
     * return a line longer by up to 3.97 a here, or none, or a different one each
     * way.
     */
    private static void offTheOppositeLatitude() {
        Axes oblate = new Axes(3, 3, 1);
        Object[][] rows = {
                {WGS84, 0.0, 0.0, 1e-9, 179.396494, 19970326.3621784374},
                {oblate, 0.0, 0.0, 1e-6, 60.0, 3.1415926535713938},
                {new Axes(2, 2, 1), 0.0, 0.0, 1e-8, 90.0, 3.1415926535897371},
                {CAYLEY, 0.0, -10.086985286325216, -1.4198746245516132e-10, -134.89182455636777, 2.78893054429421294},
                {WGS84, -22.775646393554393, -38.341491994607026, 22.775645856616233, 142.21474457267462,
                        19975382.6174225993},
                {oblate, 64.21348025032783, -179.25384080037475, -64.21350295122107, -41.905906081437,
                        6.19008435628861},
        };
        for (Object[] row : rows) {
            Axes axes = (Axes) row[0];
            Point first = new Point((Double) row[1], (Double) row[2]);
            Point second = new Point((Double) row[3], (Double) row[4]);
            for (List<Point> pair : List.of(List.of(first, second), List.of(second, first))) {
                TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(pair.get(0), pair.get(1), axes);
                String label = axes + " " + pair + ": " + result;
                check(Math.abs(result.distance() - (Double) row[5]) <= 1e-13 * axes.b(), label);
                check(result.reducedLength() > 0 && !result.ambiguous(), label);
            }
        }
        // Two equal lines 0.0008 degrees on either side of a middle one (Geod3Solve).
        for (double[] row : new double[][] {
                {10, 3, 1, 0, 60, 0, 120.535933, 10.12620287043572},
                {10, 1, 1, 10, 90, -10, -177.9914809, 10.19568890967229},
        }) {
            Axes axes = new Axes(row[0], row[1], row[2]);
            Point first = new Point(row[3], row[4]);
            Point second = new Point(row[5], row[6]);
            for (List<Point> pair : List.of(List.of(first, second), List.of(second, first))) {
                TriaxialGeodesic.InverseResult result = TriaxialGeodesic.inverse(pair.get(0), pair.get(1), axes);
                String label = axes + " " + pair + ": " + result;
                check(Math.abs(result.distance() - row[7]) <= 1e-13 * axes.b(), label);
                check(result.reducedLength() > 0 && result.ambiguous(), label);
            }
        }
    }

    /** Pairs on which the solver returned a longer line or missed its twin. */
    private static void missedTwins() {
        // Two lines (GeodSolve -E: a12 = 180); the second pair leaves at 84.653 or 95.347.
        check(TriaxialGeodesic.inverse(new Point(56.498851074138656, 73.3711513504386),
                new Point(-56.498851074138656, -106.96175927177791), WGS84).ambiguous(), "0.25 m past the end");
        TriaxialGeodesic.InverseResult far = TriaxialGeodesic.inverse(
                new Point(46.70632972265594, -146.33687264285982),
                new Point(-46.70632972265594, 33.25126577895717), WGS84);
        check(far.ambiguous() && Math.abs(far.initialAzimuthDegrees() - 84.653) < 1e-3, "200 m past the end");
        // Geod3Solve: 4.44854998044845 at heading 90.2109; the middle line is 3.3e-10 longer.
        TriaxialGeodesic.InverseResult middle = TriaxialGeodesic.inverse(
                new Point(0, 53.794077057391405), new Point(0, 143.99637335885507), new Axes(3, 2, 1));
        check(middle.distance() <= 4.44854998044845 + 1e-12 && middle.ambiguous() && middle.reducedLength() > 0,
                "middle line returned: " + middle);
        // The flag needs the finest fan around a focus of a nearly round surface.
        check(TriaxialGeodesic.inverse(new Point(72.92700946331024, 0),
                new Point(-72.92700946331024, 179.99998831015952),
                new Axes(1.0000002212619115, 1.0000002212619115, 1)).ambiguous(), "nearly round surface");
        // Without a cut-off the search over pairs of equal lines takes 17 times longer.
        long start = System.nanoTime();
        TriaxialGeodesic.inverse(new Point(90, 0), new Point(-89.99999999999608, -179.99999999997146),
                new Axes(3.5203916376095474, 1, 1));
        check(System.nanoTime() - start < 4_000_000_000L, "equal lines: too slow");
    }

    /**
     * Every line from an umbilic is the shortest one until it meets the
     * opposite umbilic, so the inverse has to return the length of the direct
     * line. Points closer to it than the seed tracer's error used to give
     * NO_CONVERGENCE or a line longer by up to 9e-5 b.
     */
    private static void umbilicToNearOpposite() {
        Point start = new Point(90, 0);
        for (Axes axes : List.of(CAYLEY, EARTH3, new Axes(3, 2, 1))) {
            double whole = TriaxialGeodesic.inverse(start, new Point(-90, 180), axes).distance();
            for (double gap : new double[] {1e-8, 1e-6, 1e-4}) {
                for (double heading : new double[] {0, 63, 118}) {
                    double length = whole - gap * axes.b();
                    TriaxialGeodesic.DirectResult direct = TriaxialGeodesic.direct(start, heading, length, axes);
                    Point end = new Point(direct.beta(), direct.omega());
                    for (TriaxialGeodesic.InverseResult result : List.of(
                            TriaxialGeodesic.inverse(start, end, axes), TriaxialGeodesic.inverse(end, start, axes))) {
                        String label = axes + " heading " + heading + ", " + gap + " b before the opposite umbilic";
                        check(Math.abs(result.distance() - length) <= 2e-13 * axes.b(),
                                label + ": " + result.distance() + " for " + length);
                        check(!result.ambiguous(), label + ": ambiguous");
                    }
                }
            }
        }
    }
}
