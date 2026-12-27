package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.model.AreaOfUse;
import io.github.omcoskun.converttools.coordinates.model.CrsDefinition;
import io.github.omcoskun.converttools.coordinates.model.CrsKind;
import io.github.omcoskun.converttools.coordinates.model.CrsPoint;
import io.github.omcoskun.converttools.coordinates.projection.CrsTransformer;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

/**
 * The list of coordinate reference systems and what is said about each.
 * Compared with contracts/crs-catalog.csv, which is made from PROJ's projinfo
 * and which the JavaScript core also checks.
 */
public final class CrsCatalogTest {
    private static final Map<String, CrsKind> KINDS = Map.of(
            "geographic", CrsKind.GEOGRAPHIC,
            "geographic3D", CrsKind.GEOGRAPHIC_3D,
            "geocentric", CrsKind.GEOCENTRIC,
            "projected", CrsKind.PROJECTED
    );

    private CrsCatalogTest() {
    }

    public static void main(String[] args) throws IOException {
        Path vectors = Path.of(args.length > 0 ? args[0] : "contracts/test-vectors");
        Path contracts = vectors.toAbsolutePath().getParent();
        List<CrsDefinition> expected = read(contracts.resolve("crs-catalog.csv"));
        checkDefinitions(expected);
        checkSupported(expected);
        checkAreas(expected);
        System.out.println("Java CRS catalogue tests passed.");
    }

    private static List<CrsDefinition> read(Path file) throws IOException {
        List<String> lines = Files.readAllLines(file, StandardCharsets.UTF_8);
        check(lines.get(0).equals("code,name,kind,axes,unit,datum,west,south,east,north"),
                "crs-catalog.csv header changed: " + lines.get(0));
        List<CrsDefinition> result = new ArrayList<>();
        for (String line : lines.subList(1, lines.size())) {
            String[] row = line.split(",", -1);
            check(row.length == 10, "crs-catalog.csv bad row: " + line);
            for (int index = 0; index < row.length; index++) {
                row[index] = ErrorContractTest.unescape(row[index]);
            }
            check(KINDS.containsKey(row[2]), "unknown kind: " + line);
            result.add(new CrsDefinition(
                    row[0], row[1], KINDS.get(row[2]), List.of(row[3].split(" ")), row[4], row[5],
                    new AreaOfUse(
                            Double.parseDouble(row[6]),
                            Double.parseDouble(row[7]),
                            Double.parseDouble(row[8]),
                            Double.parseDouble(row[9]))));
        }
        check(result.size() == 126, "crs-catalog.csv has " + result.size() + " rows");
        return result;
    }

    private static void checkDefinitions(List<CrsDefinition> expected) {
        List<String> codes = expected.stream().map(CrsDefinition::code).toList();
        equal(CrsTransformer.SUPPORTED_CRS_CODES, codes, "SUPPORTED_CRS_CODES");
        for (CrsDefinition row : expected) {
            equal(CrsTransformer.describe(row.code()), row, row.code());
        }
        unchangeable(CrsTransformer.SUPPORTED_CRS_CODES);
        unchangeable(CrsTransformer.describe("EPSG:4326").axes());
        List<String> axes = new ArrayList<>(List.of("easting", "northing"));
        CrsDefinition copy = new CrsDefinition("EPSG:3857", "", CrsKind.PROJECTED, axes, "metre", "",
                new AreaOfUse(-180, -90, 180, 90));
        axes.clear();
        equal(copy.axes(), List.of("easting", "northing"), "the axes must be copied");
    }

    private static void checkSupported(List<CrsDefinition> expected) {
        List<String> found = new ArrayList<>();
        for (int number = 0; number <= 100000; number++) {
            if (CrsTransformer.isSupported("EPSG:" + number)) {
                found.add("EPSG:" + number);
            }
        }
        equal(found, CrsTransformer.SUPPORTED_CRS_CODES, "isSupported over all numbers");

        for (String text : List.of("EPSG:4326", "4326", "epsg:4326", " EPSG:4326\t", "EPSG:04326", "\u00A04326")) {
            check(CrsTransformer.isSupported(text), "must be supported: '" + text + "'");
            equal(CrsTransformer.describe(text).code(), "EPSG:4326", "'" + text + "'");
            equal(CrsTransformer.normalizeEpsg(text), "EPSG:4326", "'" + text + "'");
        }
        List<String> unknown = new ArrayList<>(List.of(
                "", " ", "EPSG:", "EPSG", "WGS84", "EPSG:32600", "EPSG:32661", "EPSG:32700", "EPSG:32761",
                "EPSG:4326.0", "-4326", "+4326", "EPSG 4326", "EPSG::4326", "urn:ogc:def:crs:EPSG::4326",
                "EPSG:99999999999999999999", "\u0664\u0663\u0662\u0666", "EPSG:32601\u2013EPSG:32660",
                "1".repeat(100000)));
        unknown.add(null);
        for (String text : unknown) {
            check(!CrsTransformer.isSupported(text), "must not be supported: " + text);
            expect(ErrorCode.UNSUPPORTED_CRS, () -> CrsTransformer.describe(text));
        }

        // The x/y calls keep their own, shorter list: x and y cannot hold three
        // coordinates.
        for (CrsDefinition row : expected) {
            if (row.kind() == CrsKind.GEOCENTRIC || row.kind() == CrsKind.GEOGRAPHIC_3D) {
                expect(ErrorCode.UNSUPPORTED_CRS, () -> CrsTransformer.normalizeEpsg(row.code()));
                expect(ErrorCode.UNSUPPORTED_CRS,
                        () -> CrsTransformer.transform(row.code(), "EPSG:4326", 0, 0));
                expect(ErrorCode.UNSUPPORTED_CRS,
                        () -> CrsTransformer.transform("EPSG:4326", row.code(), 0, 0));
            } else {
                equal(CrsTransformer.normalizeEpsg(row.code()), row.code(), "normalizeEpsg");
            }
        }
        equal(CrsTransformer.SUPPORTED_CRS, List.of("EPSG:4326", "EPSG:3857",
                "EPSG:32601\u2013EPSG:32660", "EPSG:32701\u2013EPSG:32760", "EPSG:5041", "EPSG:5042"),
                "SUPPORTED_CRS must not change");
    }

    /** The middle of each area of use can be written in that system. */
    private static void checkAreas(List<CrsDefinition> expected) {
        for (CrsDefinition row : expected) {
            AreaOfUse area = CrsTransformer.describe(row.code()).areaOfUse();
            CrsPoint middle = CrsPoint.geographic3D("EPSG:4979",
                    (area.south() + area.north()) / 2, (area.west() + area.east()) / 2, 0);
            CrsPoint written = CrsTransformer.transform(middle, row.code());
            equal(written.crs(), row.code(), "code of the result");
            equal(written.kind(), row.kind(), "kind of the result");
        }
    }

    private static void unchangeable(List<String> list) {
        try {
            list.set(0, "changed");
        } catch (UnsupportedOperationException expected) {
            return;
        }
        throw new AssertionError("the list can be changed: " + list.get(0));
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
