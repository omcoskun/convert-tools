package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.model.CrsKind;
import io.github.omcoskun.converttools.coordinates.model.CrsPoint;
import io.github.omcoskun.converttools.coordinates.model.CrsTransformation;
import io.github.omcoskun.converttools.coordinates.model.GeocentricCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeodeticCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.CrsTransformer;
import io.github.omcoskun.converttools.coordinates.projection.Geocentric;

import java.util.List;
import java.util.Random;
import java.util.function.Supplier;

/**
 * Points with named coordinates and their transformation. The numbers must be
 * those of the older calls, bit for bit: {@code CrsTransformer.transform} with
 * x and y for two dimensions, {@code Geocentric} for three.
 */
public final class CrsPointTest {
    private static final List<String> FLAT = List.of(
            "EPSG:4326", "EPSG:3857", "EPSG:32636", "EPSG:32736", "EPSG:32601", "EPSG:32760",
            "EPSG:5041", "EPSG:5042");
    private static final double NAN = Double.NaN;
    private static final double INFINITE = Double.POSITIVE_INFINITY;

    private CrsPointTest() {
    }

    public static void main(String[] args) {
        checkFactories();
        checkAccessors();
        checkEquality();
        checkTwoDimensions();
        checkThreeDimensions();
        checkHeightRules();
        checkFarBelowGround();
        checkSameSystem();
        checkErrors();
        System.out.println("Java CRS point tests passed.");
    }

    private static void checkFactories() {
        CrsPoint point = CrsPoint.geographic(" epsg:4326 ", 39.5, 32.5);
        equal(point.crs(), "EPSG:4326", "normalised code");
        equal(point.kind(), CrsKind.GEOGRAPHIC, "kind");
        equal(CrsPoint.geographic3D("4979", 1, 2, 3).kind(), CrsKind.GEOGRAPHIC_3D, "kind");
        equal(CrsPoint.geocentric("4978", 1, 2, 3).kind(), CrsKind.GEOCENTRIC, "kind");
        for (String crs : FLAT.subList(1, FLAT.size())) {
            equal(CrsPoint.projected(crs, 1, 2).kind(), CrsKind.PROJECTED, "kind");
        }

        // A code of another kind: the message names the call that fits.
        refused("geographic3D(crs, latitude, longitude, height)", () -> CrsPoint.geographic("4979", 1, 2));
        refused("geocentric(crs, x, y, z)", () -> CrsPoint.geographic("4978", 1, 2));
        refused("projected(crs, easting, northing)", () -> CrsPoint.geographic("32636", 1, 2));
        refused("geographic(crs, latitude, longitude)", () -> CrsPoint.geographic3D("4326", 1, 2, 3));
        refused("EPSG:4979", () -> CrsPoint.geographic3D("4326", 1, 2, 3));
        refused("geographic3D(crs, latitude, longitude, height)", () -> CrsPoint.geocentric("4979", 1, 2, 3));
        refused("geographic(crs, latitude, longitude)", () -> CrsPoint.projected("4326", 1, 2));
        refused("crs", () -> CrsPoint.geographic(null, 1, 2));

        for (String unknown : List.of("", "EPSG:4230", "EPSG:32661", "WGS84")) {
            expect(ErrorCode.UNSUPPORTED_CRS, () -> CrsPoint.geographic(unknown, 1, 2));
            expect(ErrorCode.UNSUPPORTED_CRS, () -> CrsPoint.projected(unknown, NAN, 2));
        }
        for (double bad : new double[]{NAN, INFINITE, -INFINITE}) {
            expect(ErrorCode.INVALID_NUMBER, () -> CrsPoint.geographic("4326", bad, 2));
            expect(ErrorCode.INVALID_NUMBER, () -> CrsPoint.geographic("4326", 1, bad));
            expect(ErrorCode.INVALID_NUMBER, () -> CrsPoint.geographic3D("4979", bad, 2, 3));
            expect(ErrorCode.INVALID_NUMBER, () -> CrsPoint.geographic3D("4979", 1, bad, 3));
            expect(ErrorCode.INVALID_NUMBER, () -> CrsPoint.geographic3D("4979", 1, 2, bad));
            expect(ErrorCode.INVALID_NUMBER, () -> CrsPoint.geocentric("4978", bad, 2, 3));
            expect(ErrorCode.INVALID_NUMBER, () -> CrsPoint.geocentric("4978", 1, bad, 3));
            expect(ErrorCode.INVALID_NUMBER, () -> CrsPoint.geocentric("4978", 1, 2, bad));
            expect(ErrorCode.INVALID_NUMBER, () -> CrsPoint.projected("3857", bad, 2));
            expect(ErrorCode.INVALID_NUMBER, () -> CrsPoint.projected("3857", 1, bad));
        }
    }

    private static void checkAccessors() {
        CrsPoint geographic = CrsPoint.geographic("4326", 1, 2);
        CrsPoint raised = CrsPoint.geographic3D("4979", 1, 2, 3);
        CrsPoint geocentric = CrsPoint.geocentric("4978", 1, 2, 3);
        CrsPoint projected = CrsPoint.projected("3857", 1, 2);
        for (CrsPoint point : List.of(geographic, raised)) {
            equal(point.latitude(), 1.0, "latitude");
            equal(point.longitude(), 2.0, "longitude");
        }
        equal(raised.height(), 3.0, "height");
        equal(geocentric.x(), 1.0, "x");
        equal(geocentric.y(), 2.0, "y");
        equal(geocentric.z(), 3.0, "z");
        equal(projected.easting(), 1.0, "easting");
        equal(projected.northing(), 2.0, "northing");

        // The message says what the point has.
        refused("latitude, longitude", geographic::height);
        for (CrsPoint point : List.of(geographic, raised)) {
            for (Supplier<?> other : List.<Supplier<?>>of(
                    point::easting, point::northing, point::x, point::y, point::z)) {
                refused("latitude, longitude", other);
            }
        }
        for (Supplier<?> other : List.<Supplier<?>>of(geocentric::latitude, geocentric::longitude,
                geocentric::height, geocentric::easting, geocentric::northing)) {
            refused("x, y, z", other);
        }
        for (Supplier<?> other : List.<Supplier<?>>of(projected::latitude, projected::longitude,
                projected::height, projected::x, projected::y, projected::z)) {
            refused("easting, northing", other);
        }
    }

    private static void checkEquality() {
        CrsPoint point = CrsPoint.geographic3D("4979", 1, 2, 3);
        equal(point, CrsPoint.geographic3D("EPSG:4979", 1, 2, 3), "equals");
        equal(point.hashCode(), CrsPoint.geographic3D("epsg:4979", 1, 2, 3).hashCode(), "hashCode");
        for (Object other : new Object[]{
                CrsPoint.geographic3D("4979", 9, 2, 3), CrsPoint.geographic3D("4979", 1, 9, 3),
                CrsPoint.geographic3D("4979", 1, 2, 9), CrsPoint.geocentric("4978", 1, 2, 3),
                "EPSG:4979", null}) {
            check(!point.equals(other), "must differ: " + other);
        }
        check(!CrsPoint.projected("32636", 1, 2).equals(CrsPoint.projected("32637", 1, 2)), "other zone");
        check(!CrsPoint.projected("3857", 0.0, 0).equals(CrsPoint.projected("3857", -0.0, 0)),
                "0 and -0 differ, as in the other records");
        equal(CrsPoint.geographic("4326", 1.5, 2).toString(),
                "CrsPoint[crs=EPSG:4326, latitude=1.5, longitude=2.0]", "toString");
        equal(point.toString(),
                "CrsPoint[crs=EPSG:4979, latitude=1.0, longitude=2.0, height=3.0]", "toString");
        equal(CrsPoint.geocentric("4978", 1, 2, 3).toString(),
                "CrsPoint[crs=EPSG:4978, x=1.0, y=2.0, z=3.0]", "toString");
        equal(CrsPoint.projected("3857", 1, 2).toString(),
                "CrsPoint[crs=EPSG:3857, easting=1.0, northing=2.0]", "toString");
    }

    /** Every pair of systems with two coordinates, against the call with x and y. */
    private static void checkTwoDimensions() {
        Random random = new Random(1);
        int equal = 0;
        int refused = 0;
        for (int index = 0; index < 400; index++) {
            for (String source : FLAT) {
                double x;
                double y;
                if (source.equals("EPSG:4326")) {
                    x = random.nextDouble() * 370 - 185;
                    y = random.nextDouble() * 185 - 92.5;
                } else if (source.equals("EPSG:3857")) {
                    x = random.nextDouble() * 4.1e7 - 2.05e7;
                    y = random.nextDouble() * 4.1e7 - 2.05e7;
                } else {
                    x = random.nextDouble() * 1.1e6;
                    y = random.nextDouble() * 1.05e7;
                }
                for (String target : FLAT) {
                    if (source.equals(target)) {
                        continue;
                    }
                    String expected = outcome(() -> flat(target,
                            CrsTransformer.transform(source, target, x, y)));
                    String actual = outcome(() -> CrsTransformer.transform(
                            flat(source, x, y), target));
                    equal(actual, expected, source + " " + x + " " + y + " to " + target);
                    if (actual.startsWith("CrsPoint")) {
                        equal++;
                    } else {
                        refused++;
                    }
                }
            }
        }
        check(equal > 1000 && refused > 1000, "one-sided sample: " + equal + " and " + refused);
    }

    private static void checkThreeDimensions() {
        Random random = new Random(2);
        for (int index = 0; index < 2000; index++) {
            double latitude = random.nextDouble() * 180 - 90;
            double longitude = random.nextDouble() * 360 - 180;
            double height = random.nextDouble() * 20000 - 10000;
            CrsPoint raised = CrsPoint.geographic3D("4979", latitude, longitude, height);
            GeocentricCoordinate ecef = Geocentric.geodeticToEcef(latitude, longitude, height);
            CrsPoint geocentric = CrsPoint.geocentric("4978", ecef.x(), ecef.y(), ecef.z());
            equal(CrsTransformer.transform(raised, "EPSG:4978"), geocentric, "4979 to 4978");

            GeodeticCoordinate back = Geocentric.ecefToGeodetic(ecef.x(), ecef.y(), ecef.z());
            equal(CrsTransformer.transform(geocentric, "4979"),
                    CrsPoint.geographic3D("4979", back.latitude(), back.longitude(), back.height()),
                    "4978 to 4979");

            // To two dimensions the height is dropped and nothing else changes.
            for (String target : FLAT) {
                equal(outcome(() -> CrsTransformer.transform(raised, target)),
                        outcome(() -> flat(target, CrsTransformer.transform(
                                "EPSG:4326", target, longitude, latitude))),
                        "4979 to " + target);
                equal(outcome(() -> CrsTransformer.transform(geocentric, target)),
                        outcome(() -> flat(target, CrsTransformer.transform(
                                "EPSG:4326", target, back.longitude(), back.latitude()))),
                        "4978 to " + target);
            }
        }
    }

    private static void checkHeightRules() {
        for (String source : FLAT) {
            CrsPoint point = source.equals("EPSG:4326")
                    ? CrsPoint.geographic(source, 39, 33)
                    : CrsPoint.projected(source, 500000, 4000000);
            for (String target : List.of("EPSG:4979", "EPSG:4978")) {
                refused("height", () -> CrsTransformer.transform(point, target));
            }
        }
        equal(CrsTransformer.transform(CrsPoint.geographic3D("4979", 39, 33, 900), "4326"),
                CrsPoint.geographic("4326", 39, 33), "the height is dropped");
    }

    /** The same system gives the same numbers back, where a round trip would not. */
    // ECEF in kilometres, or 0, 0, 0 from a receiver without a fix, is a point
    // deep inside the Earth. Without its height it would look like a place
    // near a pole.
    private static void checkFarBelowGround() {
        CrsPoint[] points = {
                CrsPoint.geocentric("EPSG:4978", 4114.477, 2657.676, 4072.917),
                CrsPoint.geocentric("EPSG:4978", 0, 0, 0),
                CrsPoint.geographic3D(
                        "EPSG:4979", 39.933365, 32.859742, -100000.001)
        };
        for (CrsPoint point : points) {
            for (String target : new String[] {
                    "EPSG:4326", "EPSG:3857", "EPSG:32636", "EPSG:5041"}) {
                expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                        () -> CrsTransformer.transform(point, target));
            }
            check(CrsTransformer.transform(point, "EPSG:4979").height() < -100000,
                    "The height of " + point + " is not shown.");
        }
        // The limit itself, the deepest sea and a satellite pass.
        for (double height : new double[] {-100000, -10935, 35786000}) {
            equal(CrsTransformer.transform(
                            CrsPoint.geographic3D(
                                    "EPSG:4979", 39.933365, 32.859742, height),
                            "EPSG:4326"),
                    CrsPoint.geographic("EPSG:4326", 39.933365, 32.859742),
                    "height " + height);
        }
    }

    private static void checkSameSystem() {
        Random random = new Random(3);
        int moved = 0;
        for (int index = 0; index < 2000; index++) {
            double easting = 200000 + random.nextDouble() * 600000;
            double northing = random.nextDouble() * 9000000;
            CrsPoint point = CrsPoint.projected("32636", easting, northing);
            equal(CrsTransformer.transform(point, "epsg:32636"), point, "same system");
            CrsTransformation round = CrsTransformer.transform("32636", "32636", easting, northing);
            if (round.x() != easting || round.y() != northing) {
                moved++;
            }
        }
        check(moved > 100, "the round trip moves no point, so this test says nothing: " + moved);

        double edge = 20037508.342789244;
        for (CrsPoint point : List.of(
                CrsPoint.geographic("4326", -0.0, 180), CrsPoint.geographic("4326", 90, -180),
                CrsPoint.geographic3D("4979", 90, -0.0, -5), CrsPoint.geocentric("4978", 0, -0.0, 0),
                CrsPoint.geocentric("4978", 1, 2, 3), CrsPoint.projected("3857", edge, -edge),
                CrsPoint.projected("3857", 20037508.34278925, 20037508.34278925),
                CrsPoint.projected("5041", 2000000, 2000000), CrsPoint.projected("5042", 2000000, 2000000))) {
            equal(CrsTransformer.transform(point, point.crs()), point, "same system");
        }

        // The checks are those of a transformation, not fewer.
        CrsPoint above = CrsPoint.geographic("4326", 90.5, 0);
        expect(ErrorCode.LATITUDE_OUT_OF_RANGE, () -> CrsTransformer.transform(above, "4326"));
        CrsPoint raised = CrsPoint.geographic3D("4979", 0, 180.5, 0);
        expect(ErrorCode.LONGITUDE_OUT_OF_RANGE, () -> CrsTransformer.transform(raised, "4979"));
        CrsPoint outside = CrsPoint.projected("3857", 20037509, 0);
        expect(ErrorCode.OUTSIDE_CRS_DOMAIN, () -> CrsTransformer.transform(outside, "3857"));
        for (String zone : List.of("32636", "32736")) {
            CrsPoint far = CrsPoint.projected(zone, 5000000, 4000000);
            equal(outcome(() -> CrsTransformer.transform(far, zone)),
                    outcome(() -> CrsTransformer.transform(zone, zone, 5000000, 4000000)),
                    "outside the zone");
        }
    }

    private static void checkErrors() {
        CrsPoint point = CrsPoint.geographic("4326", 39, 33);
        for (String unknown : new String[]{"", "EPSG:4230", "EPSG:5254", null}) {
            expect(ErrorCode.UNSUPPORTED_CRS, () -> CrsTransformer.transform(point, unknown));
        }
        CrsPoint latitude = CrsPoint.geographic("4326", 90.000001, 0);
        expect(ErrorCode.LATITUDE_OUT_OF_RANGE, () -> CrsTransformer.transform(latitude, "3857"));
        CrsPoint raised = CrsPoint.geographic3D("4979", -91, 0, 0);
        expect(ErrorCode.LATITUDE_OUT_OF_RANGE, () -> CrsTransformer.transform(raised, "4978"));
        expect(ErrorCode.LATITUDE_OUT_OF_RANGE, () -> CrsTransformer.transform(raised, "4326"));
        CrsPoint longitude = CrsPoint.geographic3D("4979", 0, -181, 0);
        expect(ErrorCode.LONGITUDE_OUT_OF_RANGE, () -> CrsTransformer.transform(longitude, "4978"));
        CrsPoint polar = CrsPoint.geographic("4326", 86, 0);
        expect(ErrorCode.OUTSIDE_CRS_DOMAIN, () -> CrsTransformer.transform(polar, "3857"));
        CrsPoint huge = CrsPoint.geocentric("4978", 1.7e308, 1.7e308, 1.7e308);
        expect(ErrorCode.INVALID_NUMBER, () -> CrsTransformer.transform(huge, "4979"));
    }

    private static CrsPoint flat(String crs, double x, double y) {
        return crs.equals("EPSG:4326")
                ? CrsPoint.geographic(crs, y, x)
                : CrsPoint.projected(crs, x, y);
    }

    private static CrsPoint flat(String target, CrsTransformation result) {
        equal(result.target(), target, "target");
        return flat(target, result.x(), result.y());
    }

    /** The result as text, or the error code. The text of a double is exact. */
    private static String outcome(Supplier<?> action) {
        try {
            return action.get().toString();
        } catch (ConvertToolsException error) {
            return error.code().name();
        }
    }

    private static void refused(String hint, Supplier<?> action) {
        try {
            action.get();
        } catch (ConvertToolsException error) {
            check(error.code() == ErrorCode.INVALID_ARGUMENT, error.code() + " != INVALID_ARGUMENT");
            check(error.getMessage().contains(hint), "no '" + hint + "' in: " + error.getMessage());
            return;
        }
        throw new AssertionError("expected INVALID_ARGUMENT, " + hint);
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
