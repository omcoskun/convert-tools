package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.model.AreaOfUse;
import io.github.omcoskun.converttools.coordinates.model.CrsDefinition;
import io.github.omcoskun.converttools.coordinates.model.CrsKind;
import io.github.omcoskun.converttools.coordinates.model.CrsPoint;
import io.github.omcoskun.converttools.coordinates.projection.CrsTransformer;
import io.github.omcoskun.converttools.coordinates.turkiye.TurkiyeCrs;
import io.github.omcoskun.converttools.coordinates.turkiye.TurkiyeTransformation;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.function.Supplier;

/**
 * TUREF and ED50 in Türkiye (contracts/turkiye-crs.csv and
 * contracts/test-vectors/turkiye-tm.csv).
 */
public final class TurkiyeCrsTest {
    private static final List<String> WGS84 = List.of("EPSG:4326", "EPSG:4978", "EPSG:4979");
    private static final double METRES_PER_DEGREE = 6378137 * Math.PI / 180;
    private static final double SOUTH = 34.2;
    private static final double NORTH = 43.45;
    private static final double WEST = 25.62;
    private static final double EAST = 44.83;

    private TurkiyeCrsTest() {
    }

    public static void main(String[] args) throws IOException {
        Path vectors = Path.of(args.length > 0 ? args[0] : "contracts/test-vectors");
        checkCatalogue(vectors.toAbsolutePath().getParent().resolve("turkiye-crs.csv"));
        checkVectors(vectors.resolve("turkiye-tm.csv"));
        checkEveryPair();
        checkNullTransformation();
        checkGeocentric();
        checkSameSystem();
        checkArea();
        checkFarGridPositions();
        checkZoneNumbers();
        checkFarBelowGround();
        checkErrors();
        checkSeparateFromCrsTransformer();
        System.out.println("Java Türkiye CRS tests passed.");
    }

    private static void checkCatalogue(Path file) throws IOException {
        List<CrsDefinition> expected = new ArrayList<>();
        for (Map<String, String> row : EvidenceTest.rows(file)) {
            expected.add(new CrsDefinition(
                    row.get("code"), row.get("name"), CrsCatalogTest.KINDS.get(row.get("kind")),
                    List.of(row.get("axes").split(" ")), ErrorContractTest.unescape(row.get("unit")),
                    row.get("datum"),
                    new AreaOfUse(number(row, "west"), number(row, "south"),
                            number(row, "east"), number(row, "north"))));
        }
        equal(expected.size(), 36, "rows of turkiye-crs.csv");
        // The partners of TUREF are described as everywhere else.
        WGS84.forEach(code -> expected.add(CrsTransformer.describe(code)));
        expected.sort((a, b) -> Integer.compare(epsg(a.code()), epsg(b.code())));
        equal(TurkiyeCrs.CODES, expected.stream().map(CrsDefinition::code).toList(), "CODES");
        for (CrsDefinition row : expected) {
            equal(TurkiyeCrs.describe(row.code()), row, row.code());
            equal(TurkiyeCrs.describe(" epsg:" + epsg(row.code()) + " "), row, "spelling");
            equal(TurkiyeCrs.describe(Integer.toString(epsg(row.code()))), row, "spelling");
        }
        try {
            TurkiyeCrs.CODES.set(0, "changed");
        } catch (UnsupportedOperationException unchangeable) {
            return;
        }
        throw new AssertionError("CODES can be changed");
    }

    private static void checkVectors(Path file) throws IOException {
        List<String> failures = new ArrayList<>();
        double largestForward = 0;
        double largestInverse = 0;
        List<Map<String, String>> rows = EvidenceTest.rows(file);
        for (Map<String, String> row : rows) {
            String crs = row.get("crs");
            String base = isEd50(crs) ? "EPSG:4230" : "EPSG:5252";
            double difference;
            if (row.get("direction").equals("forward")) {
                CrsPoint actual = within(CrsPoint.geographic(
                        base, number(row, "latitude"), number(row, "longitude")), crs);
                difference = Math.max(Math.abs(actual.northing() - number(row, "expected_northing")),
                        Math.abs(actual.easting() - number(row, "expected_easting")));
                largestForward = Math.max(largestForward, difference);
            } else {
                CrsPoint actual = within(CrsPoint.projected(
                        crs, number(row, "easting"), number(row, "northing")), base);
                difference = METRES_PER_DEGREE * Math.hypot(
                        actual.latitude() - number(row, "expected_latitude"),
                        (actual.longitude() - number(row, "expected_longitude"))
                                * Math.cos(Math.toRadians(actual.latitude())));
                largestInverse = Math.max(largestInverse, difference);
            }
            if (!(difference <= number(row, "tolerance_metres"))) {
                failures.add(row.get("id") + ": " + difference + " m");
            }
        }
        equal(rows.size(), 3549, "rows of turkiye-tm.csv");
        check(failures.isEmpty(), failures.size() + " rows: " + failures.subList(0, Math.min(5, failures.size())));
        System.out.printf(Locale.ROOT, "Türkiye projections: %d rows, largest difference %.2e m, inverse %.2e m%n",
                rows.size(), largestForward, largestInverse);
    }

    /** Which systems go together, written down here a second time. */
    private static void checkEveryPair() {
        for (String source : TurkiyeCrs.CODES) {
            double longitude = longitudeFor(source);
            CrsPoint point = place(source);
            for (String target : TurkiyeCrs.CODES) {
                String actual = outcome(() -> TurkiyeCrs.transform(point, target));
                String expected;
                if (isEd50(source) != isEd50(target)) {
                    expected = "UNSUPPORTED_CRS";
                } else if (isFlat(source) && !isFlat(target)) {
                    expected = "INVALID_ARGUMENT";
                } else if (zoneNumber(target) != 0 && Math.abs(longitude - 3 * zoneNumber(target)) > 5.7) {
                    // More than 500 km from the central meridian.
                    expected = "OUTSIDE_CRS_DOMAIN";
                } else if (WGS84.contains(source) != WGS84.contains(target)) {
                    expected = target + " " + "EPSG:5261" + " 1.0";
                } else {
                    expected = target + " null 0.0";
                }
                equal(actual, expected, source + " to " + target);
                if (actual.contains(" ")) {
                    // Back again: the same place to 0.2 mm (GRS 80 and WGS 84
                    // differ by 0.1 mm), or to 10 nm within one datum.
                    CrsPoint there = TurkiyeCrs.transform(point, target).point();
                    if (isFlat(source) == isFlat(target)) {
                        CrsPoint back = TurkiyeCrs.transform(there, source).point();
                        near(distance(back, point), 0, actual.contains("null") ? 1e-8 : 2e-4,
                                source + " to " + target + " and back");
                    }
                }
            }
        }
    }

    /** Ankara, or a place in the zone if the easting has its number. */
    private static double longitudeFor(String crs) {
        int zone = zoneNumber(crs);
        return zone == 0 ? 32.86 : Math.min(3 * zone, 44.5);
    }

    private static CrsPoint place(String crs) {
        double longitude = longitudeFor(crs);
        return isEd50(crs)
                ? TurkiyeCrs.transform(CrsPoint.geographic("4230", 39.93, longitude), crs).point()
                : TurkiyeCrs.transform(CrsPoint.geographic3D("5251", 39.93, longitude, 900), crs).point();
    }

    /** The number at the start of every easting of a system, or 0. */
    private static int zoneNumber(String crs) {
        String[] name = TurkiyeCrs.describe(crs).name().split("Gauss-Kruger zone ");
        return name.length == 1 ? 0 : Integer.parseInt(name[1]);
    }

    /** Metres, for two points in one system. */
    private static double distance(CrsPoint a, CrsPoint b) {
        return switch (a.kind()) {
            case GEOGRAPHIC, GEOGRAPHIC_3D -> METRES_PER_DEGREE * Math.hypot(
                    a.latitude() - b.latitude(), a.longitude() - b.longitude());
            case GEOCENTRIC -> Math.hypot(Math.hypot(a.x() - b.x(), a.y() - b.y()), a.z() - b.z());
            case PROJECTED -> Math.hypot(a.easting() - b.easting(), a.northing() - b.northing());
        };
    }

    /** EPSG:5261 copies the numbers of a system of the same kind. */
    private static void checkNullTransformation() {
        Random random = new Random(41);
        for (int index = 0; index < 200; index++) {
            double latitude = SOUTH + random.nextDouble() * (NORTH - SOUTH);
            double longitude = WEST + random.nextDouble() * (EAST - WEST);
            double height = 5000 * random.nextDouble();
            CrsPoint flat = CrsPoint.geographic("5252", latitude, longitude);
            CrsPoint raised = CrsPoint.geographic3D("5251", latitude, longitude, height);
            equal(across(flat, "4326"), CrsPoint.geographic("4326", latitude, longitude), "2D");
            equal(across(CrsPoint.geographic("4326", latitude, longitude), "5252"), flat, "2D");
            equal(across(raised, "4979"), CrsPoint.geographic3D("4979", latitude, longitude, height), "3D");
            equal(across(raised, "4326"), CrsPoint.geographic("4326", latitude, longitude), "3D to 2D");
            CrsPoint ecef = within(raised, "5250");
            equal(across(ecef, "4978"), CrsPoint.geocentric("4978", ecef.x(), ecef.y(), ecef.z()), "x, y, z");
            // The projection is that of TUREF, also for a point of WGS 84.
            CrsPoint grid = within(flat, "5254");
            equal(across(CrsPoint.geographic("4326", latitude, longitude), "5254"), grid, "to TM30");
            equal(across(grid, "4326").latitude(), within(grid, "5252").latitude(), "from TM30");
            // Within WGS 84 the numbers are those of CrsTransformer.
            CrsPoint wgs = CrsPoint.geographic3D("4979", latitude, longitude, height);
            equal(within(wgs, "4978"), CrsTransformer.transform(wgs, "4978"), "WGS 84");
        }
    }

    /**
     * TUREF uses GRS 80, WGS 84 its own ellipsoid. Reference values:
     * GeographicLib 2.7, {@code CartConvert -e 6378137 1/298.257222101 -p 9}
     * and the same without -e.
     */
    private static void checkGeocentric() {
        double[][] rows = {
                // latitude, longitude, height, x, y, z on GRS 80, x, y, z on WGS 84
                {39, 35, 1000, 4066356.336621287, 2847293.359949045, 3992946.343037077,
                        4066356.336594843, 2847293.359930529, 3992946.343142777},
                {34.2, 25.62, -50, 4761581.767898244, 2283411.723408327, 3564788.835099612,
                        4761581.767873552, 2283411.723396486, 3564788.835198694},
                {43.45, 44.83, 5137, 3291719.792952737, 3272244.062985975, 4367463.394258470,
                        3291719.792927177, 3272244.062960566, 4367463.394368480},
                {41, 29, 0, 4216183.902322385, 2337068.899646756, 4162423.200578053,
                        4216183.902292576, 2337068.899630232, 4162423.200685900},
        };
        for (double[] row : rows) {
            CrsPoint turef = CrsPoint.geographic3D("5251", row[0], row[1], row[2]);
            CrsPoint grs80 = CrsPoint.geocentric("5250", row[3], row[4], row[5]);
            CrsPoint wgs84 = CrsPoint.geocentric("4978", row[6], row[7], row[8]);
            near(distance(within(turef, "5250"), grs80), 0, 5e-9, "TUREF to x, y, z");
            near(distance(across(turef, "4978"), wgs84), 0, 5e-9, "TUREF to WGS 84 x, y, z");
            for (CrsPoint back : List.of(within(grs80, "5251"), across(wgs84, "5251"))) {
                near(distance(back, turef), 0, 5e-9, "x, y, z to TUREF");
                near(back.height(), row[2], 5e-9, "height");
            }
        }
    }

    private static void checkSameSystem() {
        for (String code : TurkiyeCrs.CODES) {
            CrsPoint point = place(code);
            equal(within(point, code), point, "same system");
        }
        expect(ErrorCode.OUTSIDE_CRS_DOMAIN, () -> TurkiyeCrs.transform(CrsPoint.geographic("5252", 50, 30), "5252"));
        expect(ErrorCode.LATITUDE_OUT_OF_RANGE,
                () -> TurkiyeCrs.transform(CrsPoint.geographic("5252", 91, 30), "5252"));
    }

    private static void checkArea() {
        double[] latitudes = {SOUTH, NORTH};
        double[] longitudes = {WEST, EAST};
        for (String code : TurkiyeCrs.CODES) {
            String base = isEd50(code) ? "4230" : isFlat(code) ? "5252" : "5251";
            for (double latitude : latitudes) {
                for (double longitude : longitudes) {
                    int zone = zoneNumber(code);
                    if (zone != 0 && Math.abs(longitude - 3 * zone) > 5.7) {
                        continue;
                    }
                    // A corner survives the rounding of the other coordinates.
                    CrsPoint there = TurkiyeCrs.transform(at(base, latitude, longitude), code).point();
                    CrsPoint back = TurkiyeCrs.transform(there, base).point();
                    CrsPoint again = TurkiyeCrs.transform(back, code).point();
                    near(distance(again, there), 0, 1e-8, code + " corner");
                    // 10 cm outside is outside.
                    double beyond = latitude == SOUTH ? latitude - 1e-6 : latitude + 1e-6;
                    double aside = longitude == WEST ? longitude - 1e-6 : longitude + 1e-6;
                    expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                            () -> TurkiyeCrs.transform(at(base, beyond, longitude), code), code);
                    expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                            () -> TurkiyeCrs.transform(at(base, latitude, aside), code), code);
                }
            }
            if (TurkiyeCrs.describe(code).kind() == CrsKind.PROJECTED) {
                CrsPoint point = place(code);
                CrsPoint swapped = CrsPoint.projected(code, point.northing(), point.easting());
                expect(ErrorCode.OUTSIDE_CRS_DOMAIN, () -> TurkiyeCrs.transform(swapped, base), code + " swapped");
            }
        }
        for (String code : List.of("4326", "5252")) {
            // Ankara with longitude for latitude.
            expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                    () -> TurkiyeCrs.transform(CrsPoint.geographic(code, 32.86, 39.93), "5254"));
        }
        // Without the zone prefix, and with that of another zone.
        expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                () -> TurkiyeCrs.transform(CrsPoint.projected("5271", 500000, 4400000), "5252"));
        expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                () -> TurkiyeCrs.transform(CrsPoint.projected("5271", 9500000, 4400000), "5252"));
        // x, y and z of a place on the other side of the Earth.
        expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                () -> TurkiyeCrs.transform(CrsPoint.geocentric("5250", -4066356, -2847293, 3992946), "5251"));
    }

    /**
     * The series of the inverse projection means nothing far from the central
     * meridian, and the meridian comes back to Türkiye after going round the
     * Earth. No such position may come out as one in Türkiye.
     */
    private static void checkFarGridPositions() {
        Random random = new Random(42);
        for (int index = 0; index < 200000; index++) {
            double size = Math.pow(10, 6.5 + 4 * random.nextDouble());
            double easting = (random.nextDouble() - 0.5) * 2 * size;
            double northing = (random.nextDouble() - 0.5) * 2 * size;
            if (Math.abs(easting - 500000) < 2.5e6 && northing > 3.5e6 && northing < 5.5e6) {
                continue;
            }
            expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                    () -> TurkiyeCrs.transform(CrsPoint.projected("5254", easting, northing), "5252"),
                    easting + " " + northing);
        }
        double around = 2 * Math.PI * 6367449.1458;
        for (double northing : new double[]{4400000 + around, 4400000 - around, -4400000, around / 2 - 4400000}) {
            expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                    () -> TurkiyeCrs.transform(CrsPoint.projected("5254", 500000, northing), "5252"), "" + northing);
        }
        for (double huge : new double[]{1e30, 1e308, -1e308, Double.MAX_VALUE}) {
            expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                    () -> TurkiyeCrs.transform(CrsPoint.projected("5254", huge, 4400000), "5252"));
            expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                    () -> TurkiyeCrs.transform(CrsPoint.projected("5254", 500000, huge), "5252"));
        }
    }

    /**
     * EPSG:5269 to 5275 and 2206 to 2212 write the zone number before the
     * easting. Under the code of a neighbouring zone, half of such eastings
     * would be a place in Türkiye about 740 km away.
     */
    private static void checkZoneNumbers() {
        int count = 0;
        for (int[] codes : new int[][]{{5269, 5252}, {2206, 4230}}) {
            String geographic = "" + codes[1];
            for (int zone = 9; zone <= 15; zone++) {
                double longitude = Math.min(3 * zone, 44.5);
                CrsPoint point = TurkiyeCrs.transform(CrsPoint.geographic(geographic, 39, longitude),
                        "" + (codes[0] + zone - 9)).point();
                equal((int) (point.easting() / 1e6), zone, "zone number");
                near(TurkiyeCrs.transform(point, geographic).point().longitude(), longitude, 1e-12, "zone " + zone);
                for (int other = 9; other <= 15; other++) {
                    if (other == zone) {
                        continue;
                    }
                    String code = "" + (codes[0] + other - 9);
                    refused(ErrorCode.OUTSIDE_CRS_DOMAIN, "starts with " + other + ",", () -> TurkiyeCrs.transform(
                            CrsPoint.projected(code, point.easting(), point.northing()), geographic));
                    count++;
                }
            }
        }
        equal(count, 84, "zone pairs");
        // Writing: 500 km from the central meridian the next number would begin.
        // EPSG:5253 writes no number, so it takes both.
        for (String accepted : new String[]{"32.7 5269", "39.3 5275", "32.8 5253"}) {
            String[] parts = accepted.split(" ");
            TurkiyeCrs.transform(CrsPoint.geographic("5252", 39, Double.parseDouble(parts[0])), parts[1]);
        }
        expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                () -> TurkiyeCrs.transform(CrsPoint.geographic("5252", 39, 32.8), "5269"));
        expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                () -> TurkiyeCrs.transform(CrsPoint.geographic("5252", 39, 39.2), "5275"));
        // Here the inverse series would come back to Türkiye.
        expect(ErrorCode.OUTSIDE_CRS_DOMAIN,
                () -> TurkiyeCrs.transform(CrsPoint.projected("5253", 24025000, 2900000), "5252"));
    }

    /** As in CrsTransformer: a height that is dropped has to be possible. */
    private static void checkFarBelowGround() {
        for (String source : List.of("5251", "4979")) {
            CrsPoint deep = CrsPoint.geographic3D(source, 39, 35, -100_001);
            CrsPoint least = CrsPoint.geographic3D(source, 39, 35, -100_000);
            for (String target : List.of("5252", "4326", "5254")) {
                expect(ErrorCode.OUTSIDE_CRS_DOMAIN, () -> TurkiyeCrs.transform(deep, target), target);
                TurkiyeCrs.transform(least, target);
            }
            for (String target : List.of("5250", "5251", "4978", "4979")) {
                near(TurkiyeCrs.transform(TurkiyeCrs.transform(deep, target).point(), "5251").point().height(),
                        -100_001, 1e-3, "three coordinates keep the height");
            }
        }
        CrsPoint kilometres = CrsPoint.geocentric("5250", 4066.356, 2847.293, 3992.946);
        expect(ErrorCode.OUTSIDE_CRS_DOMAIN, () -> TurkiyeCrs.transform(kilometres, "5252"));
    }

    private static void checkErrors() {
        CrsPoint turef = CrsPoint.geographic("5252", 39, 35);
        CrsPoint ed50 = CrsPoint.geographic("4230", 39, 35);
        for (String unknown : new String[]{"", "WGS84", "EPSG:32636", "EPSG:3857", "EPSG:5636", "EPSG:9999999999",
                null}) {
            expect(ErrorCode.UNSUPPORTED_CRS, () -> TurkiyeCrs.describe(unknown), unknown);
            expect(ErrorCode.UNSUPPORTED_CRS, () -> TurkiyeCrs.transform(turef, unknown), unknown);
        }
        // A good point of the other class.
        refused(ErrorCode.UNSUPPORTED_CRS, "UTM on WGS 84",
                () -> TurkiyeCrs.transform(CrsPoint.projected("32636", 500000, 4400000), "5252"));
        equal(TurkiyeCrs.describe("EPSG:0000000000005252"), TurkiyeCrs.describe("5252"), "leading zeros");

        refused(ErrorCode.UNSUPPORTED_CRS, "2 m", () -> TurkiyeCrs.transform(ed50, "4326"));
        refused(ErrorCode.UNSUPPORTED_CRS, "2 m", () -> TurkiyeCrs.transform(turef, "23036"));
        refused(ErrorCode.UNSUPPORTED_CRS, "2 m", () -> TurkiyeCrs.transform(ed50, "5250"));
        // The height is asked for in the datum of the point.
        refused(ErrorCode.INVALID_ARGUMENT, "EPSG:5251 with height 0", () -> TurkiyeCrs.transform(turef, "4978"));
        refused(ErrorCode.INVALID_ARGUMENT, "EPSG:4979 with height 0",
                () -> TurkiyeCrs.transform(CrsPoint.geographic("4326", 39, 35), "5251"));
        // A wrong shape or pair is reported before a wrong place.
        CrsPoint away = CrsPoint.geographic("5252", 0, 0);
        expect(ErrorCode.INVALID_ARGUMENT, () -> TurkiyeCrs.transform(away, "5251"));
        expect(ErrorCode.UNSUPPORTED_CRS, () -> TurkiyeCrs.transform(away, "4230"));
        expect(ErrorCode.LONGITUDE_OUT_OF_RANGE,
                () -> TurkiyeCrs.transform(CrsPoint.geographic3D("4979", 39, 181, 0), "5251"));
        try {
            TurkiyeCrs.transform(null, "5252");
        } catch (NullPointerException expected) {
            return;
        }
        throw new AssertionError("null was accepted");
    }

    /** CrsPoint can hold every code, but each class transforms only its own. */
    private static void checkSeparateFromCrsTransformer() {
        for (String code : TurkiyeCrs.CODES) {
            if (WGS84.contains(code)) {
                continue;
            }
            check(!CrsTransformer.isSupported(code), code + " in CrsTransformer");
            check(!CrsTransformer.SUPPORTED_CRS_CODES.contains(code), code + " in CrsTransformer");
            expect(ErrorCode.UNSUPPORTED_CRS, () -> CrsTransformer.describe(code), code);
            CrsPoint point = place(code);
            for (String target : List.of("4326", "4978", "4979", code)) {
                expect(ErrorCode.UNSUPPORTED_CRS, () -> CrsTransformer.transform(point, target), code);
            }
        }
        refused(ErrorCode.UNSUPPORTED_CRS, "TurkiyeCrs",
                () -> CrsTransformer.transform(CrsPoint.geographic3D("5251", 39, 35, 0), "4979"));

        refused(ErrorCode.INVALID_ARGUMENT, "EPSG:5251", () -> CrsPoint.geographic3D("5252", 39, 35, 0));
        refused(ErrorCode.INVALID_ARGUMENT, "projected(crs, easting, northing)",
                () -> CrsPoint.geographic("5254", 39, 35));
        refused(ErrorCode.INVALID_ARGUMENT, "northing, easting",
                () -> CrsPoint.projected("5254", 500000, 4400000).latitude());
        equal(CrsPoint.projected("5254", 500000, 4400000).toString(),
                "CrsPoint[crs=EPSG:5254, easting=500000.0, northing=4400000.0]", "toString");
    }

    private static CrsPoint at(String crs, double latitude, double longitude) {
        return crs.equals("5251")
                ? CrsPoint.geographic3D(crs, latitude, longitude, 1000)
                : CrsPoint.geographic(crs, latitude, longitude);
    }

    private static CrsPoint within(CrsPoint point, String target) {
        TurkiyeTransformation result = TurkiyeCrs.transform(point, target);
        equal(result.operation() + " " + result.accuracyMetres(), "null 0.0", "one datum");
        return result.point();
    }

    private static CrsPoint across(CrsPoint point, String target) {
        TurkiyeTransformation result = TurkiyeCrs.transform(point, target);
        equal(result.operation() + " " + result.accuracyMetres(), "EPSG:5261 1.0", "two datums");
        return result.point();
    }

    private static boolean isEd50(String code) {
        int number = epsg(code);
        return number == 4230 || number < 3000 || number > 20000;
    }

    private static boolean isFlat(String code) {
        CrsKind kind = TurkiyeCrs.describe(code).kind();
        return kind == CrsKind.GEOGRAPHIC || kind == CrsKind.PROJECTED;
    }

    private static int epsg(String code) {
        return Integer.parseInt(code.substring("EPSG:".length()));
    }

    /** Code, operation and accuracy, or the error code. */
    private static String outcome(Supplier<TurkiyeTransformation> action) {
        try {
            TurkiyeTransformation result = action.get();
            return result.point().crs() + " " + result.operation() + " " + result.accuracyMetres();
        } catch (ConvertToolsException error) {
            return error.code().name();
        }
    }

    private static void refused(ErrorCode code, String hint, Supplier<?> action) {
        try {
            action.get();
        } catch (ConvertToolsException error) {
            check(error.code() == code, error.code() + " != " + code);
            check(error.getMessage().contains(hint), "no '" + hint + "' in: " + error.getMessage());
            return;
        }
        throw new AssertionError("expected " + code + ", " + hint);
    }

    private static void expect(ErrorCode expected, Supplier<?> action) {
        expect(expected, action, "");
    }

    private static void expect(ErrorCode expected, Supplier<?> action, String label) {
        Object result;
        try {
            result = action.get();
        } catch (ConvertToolsException error) {
            check(error.code() == expected, label + ": " + error.code() + " != " + expected);
            return;
        }
        throw new AssertionError(label + ": expected " + expected + ", got " + result);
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
