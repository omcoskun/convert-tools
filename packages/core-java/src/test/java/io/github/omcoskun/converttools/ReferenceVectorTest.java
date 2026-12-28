package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.Coordinates;
import io.github.omcoskun.converttools.coordinates.format.CoordinateAxis;
import io.github.omcoskun.converttools.coordinates.format.DmsFormat;
import io.github.omcoskun.converttools.coordinates.grid.Gars;
import io.github.omcoskun.converttools.coordinates.grid.Georef;
import io.github.omcoskun.converttools.coordinates.grid.Mgrs;
import io.github.omcoskun.converttools.coordinates.model.AngularCell;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;
import io.github.omcoskun.converttools.coordinates.model.CrsPoint;
import io.github.omcoskun.converttools.coordinates.model.CrsTransformation;
import io.github.omcoskun.converttools.coordinates.model.GridCell;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.CrsTransformer;
import io.github.omcoskun.converttools.coordinates.projection.UtmUps;
import io.github.omcoskun.converttools.geodesy.DirectResult;
import io.github.omcoskun.converttools.geodesy.Ellipsoid;
import io.github.omcoskun.converttools.geodesy.GeoPoint;
import io.github.omcoskun.converttools.geodesy.Geodesic;
import io.github.omcoskun.converttools.geodesy.GeodesicResult;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Supplier;

/**
 * Checks the Java core against the GeographicLib-generated contract vectors in
 * contracts/test-vectors, the same files the JavaScript core must pass.
 * Every check collects all failing rows and prints the largest error measured.
 */
public final class ReferenceVectorTest {
    private static final double METRES_PER_DEGREE = 6378137 * Math.PI / 180;

    private final Path directory;
    private final List<String> hardFailures = new ArrayList<>();

    private ReferenceVectorTest(Path directory) {
        this.directory = directory;
    }

    public static void main(String[] args) throws IOException {
        if (args.length > 1) {
            throw new IllegalArgumentException(
                    "Use at most one test-vector directory argument."
            );
        }
        ReferenceVectorTest test = new ReferenceVectorTest(
                args.length == 1 ? Path.of(args[0]) : Path.of("contracts", "test-vectors")
        );
        test.utmUpsForward();
        test.utmUpsInverse();
        test.mgrsForward();
        test.mgrsFromGrid();
        test.mgrsReverse();
        test.crs();
        test.proj();
        test.geodesicInverse();
        test.geodesicDirect();
        test.geodesicLengths();
        test.geodesicUncertainty();
        test.geodesicSample();
        test.gars();
        test.georef();
        test.displayFormats();
        if (!test.hardFailures.isEmpty()) {
            throw new AssertionError(String.join("\n", test.hardFailures));
        }
        System.out.println("Java reference vector tests passed.");
    }

    private void utmUpsForward() throws IOException {
        Check check = new Check("utm-ups-forward");
        MaxError error = new MaxError("UTM/UPS forward", "m");
        for (Map<String, String> row : read("utm-ups-forward.csv")) {
            String id = row.get("id");
            double latitude = number(row, "latitude");
            double longitude = number(row, "longitude");
            GridCoordinate grid = check.attempt(id, () -> row.get("zone").isEmpty()
                    ? UtmUps.forward(latitude, longitude)
                    : UtmUps.utmForward(latitude, longitude, Integer.parseInt(row.get("zone"))));
            if (grid == null) {
                continue;
            }
            if (grid.zone() != Integer.parseInt(row.get("expected_zone"))
                    || !hemisphere(grid.north()).equals(row.get("expected_hemisphere"))) {
                check.fail(id + ": zone " + grid.zone() + hemisphere(grid.north())
                        + " != " + row.get("expected_zone") + row.get("expected_hemisphere"));
                continue;
            }
            double distance = Math.hypot(
                    grid.easting() - number(row, "expected_easting"),
                    grid.northing() - number(row, "expected_northing")
            );
            error.add(distance, id);
            if (!(distance <= number(row, "tolerance_metres"))) {
                check.fail(id + ": off by " + distance + " m");
            }
        }
        error.print();
        check.finish();
    }

    private void utmUpsInverse() throws IOException {
        Check check = new Check("utm-ups-inverse");
        MaxError error = new MaxError("UTM/UPS inverse", "m");
        for (Map<String, String> row : read("utm-ups-inverse.csv")) {
            String id = row.get("id");
            CoordinatePoint point = check.attempt(id, () -> UtmUps.inverse(
                    Integer.parseInt(row.get("zone")),
                    row.get("hemisphere").equals("N"),
                    number(row, "easting"),
                    number(row, "northing")
            ));
            if (point == null) {
                continue;
            }
            double distance = ground(
                    point.latitude(),
                    point.longitude(),
                    number(row, "expected_latitude"),
                    number(row, "expected_longitude")
            );
            error.add(distance, id);
            if (!(distance <= number(row, "tolerance_metres"))) {
                check.fail(id + ": off by " + distance + " m");
            }
        }
        error.print();
        check.finish();
    }

    private void mgrsForward() throws IOException {
        Check check = new Check("mgrs-forward");
        for (Map<String, String> row : read("mgrs-forward.csv")) {
            String id = row.get("id");
            String code = check.attempt(id, () -> Mgrs.encode(
                    number(row, "latitude"),
                    number(row, "longitude"),
                    Integer.parseInt(row.get("precision"))
            ));
            if (code != null && !code.equals(row.get("expected_mgrs"))) {
                check.fail(id + ": " + code + " != " + row.get("expected_mgrs"));
            }
        }
        check.finish();
    }

    private void mgrsFromGrid() throws IOException {
        Check check = new Check("mgrs-from-grid");
        for (Map<String, String> row : read("mgrs-from-grid.csv")) {
            String id = row.get("id");
            int precision = Integer.parseInt(row.get("precision"));
            String code = check.attempt(id, () -> Mgrs.encode(
                    new GridCoordinate(
                            Integer.parseInt(row.get("zone")),
                            row.get("hemisphere").equals("N"),
                            number(row, "easting"),
                            number(row, "northing")
                    ),
                    precision
            ));
            if (code != null && !code.equals(row.get("expected_mgrs"))) {
                check.fail(id + ": " + code + " != " + row.get("expected_mgrs"));
            }
            // The whole-metre and millimetre rows lie in their standard zone,
            // which is the zone Coordinates.results writes; the cell rows may
            // leave it.
            if (id.startsWith("cell-")) {
                continue;
            }
            String written = check.attempt(id, () -> Coordinates.results(
                    Coordinates.fromUtmUps(
                            row.get("zone"),
                            row.get("hemisphere").equals("S") ? "south" : row.get("hemisphere"),
                            row.get("easting"),
                            row.get("northing")
                    ),
                    precision
            ).mgrs().replace(" ", ""));
            if (written != null && !written.equals(row.get("expected_mgrs"))) {
                check.fail(id + ": results " + written + " != " + row.get("expected_mgrs"));
            }
        }
        check.finish();
    }

    private void mgrsReverse() throws IOException {
        Check check = new Check("mgrs-reverse");
        MaxError gridError = new MaxError("MGRS centre grid", "m");
        MaxError pointError = new MaxError("MGRS centre point", "m");
        for (Map<String, String> row : read("mgrs-reverse.csv")) {
            String id = row.get("id");
            if (row.get("valid").equals("0")) {
                try {
                    GridCell cell = Mgrs.decode(row.get("mgrs"), true);
                    check.fail(id + ": accepted invalid MGRS as " + cell.point());
                } catch (ConvertToolsException expected) {
                    // GeographicLib rejects it as well; the reason must be a
                    // coded MGRS error.
                    if (expected.code() != ErrorCode.INVALID_MGRS
                            && expected.code() != ErrorCode.MGRS_SQUARE_NOT_IN_BAND) {
                        check.fail(id + ": rejected with " + expected.code());
                    }
                }
                continue;
            }
            GridCell cell = check.attempt(id, () -> Mgrs.decode(row.get("mgrs"), true));
            if (cell == null) {
                continue;
            }
            if (cell.zone() != Integer.parseInt(row.get("expected_zone"))
                    || !hemisphere(cell.north()).equals(row.get("expected_hemisphere"))) {
                check.fail(id + ": zone " + cell.zone() + hemisphere(cell.north()));
                continue;
            }
            double tolerance = number(row, "tolerance_metres");
            double grid = Math.hypot(
                    cell.easting() - number(row, "expected_easting"),
                    cell.northing() - number(row, "expected_northing")
            );
            double point = ground(
                    cell.point().latitude(),
                    cell.point().longitude(),
                    number(row, "expected_latitude"),
                    number(row, "expected_longitude")
            );
            gridError.add(grid, id);
            pointError.add(point, id);
            if (!(grid <= tolerance) || !(point <= tolerance)) {
                check.fail(id + ": grid off " + grid + " m, point off " + point + " m");
            }
        }
        gridError.print();
        pointError.print();
        check.finish();
    }

    private void crs() throws IOException {
        Check check = new Check("crs");
        Map<String, MaxError> errors = new LinkedHashMap<>();
        MaxError roundTrip = new MaxError("CRS round-trip", "m");
        for (Map<String, String> row : read("coordinate-projections.csv")) {
            String id = row.get("id");
            String target = row.get("target_crs");
            double latitude = number(row, "latitude");
            double longitude = number(row, "longitude");
            CrsTransformation projected = check.attempt(id, () ->
                    CrsTransformer.transform("EPSG:4326", target, longitude, latitude));
            if (projected == null) {
                continue;
            }
            String family = target.replaceAll("^EPSG:(32[67])\\d\\d$", "EPSG:$1xx");
            MaxError error = errors.computeIfAbsent(family, key -> new MaxError("CRS " + key, "m"));
            double distance = Math.hypot(
                    projected.x() - number(row, "expected_x"),
                    projected.y() - number(row, "expected_y")
            );
            error.add(distance, id);
            if (!(distance <= number(row, "output_tolerance"))) {
                check.fail(id + ": off by " + distance + " m");
                continue;
            }
            CrsTransformation restored = check.attempt(id + " reverse", () ->
                    CrsTransformer.transform(target, "EPSG:4326", projected.x(), projected.y()));
            if (restored == null) {
                continue;
            }
            double back = Math.abs(latitude) == 90
                    ? Math.abs(restored.y() - latitude) * METRES_PER_DEGREE
                    : ground(restored.y(), restored.x(), latitude, longitude);
            roundTrip.add(back, id);
            if (!(back <= number(row, "roundtrip_tolerance_metres"))) {
                check.fail(id + ": round-trip off by " + back + " m");
            }
        }
        errors.values().forEach(MaxError::print);
        roundTrip.print();
        check.finish();
    }

    /**
     * UTM, UPS and ECEF in both directions against PROJ, a second opinion next to
     * GeographicLib (the mirror of packages/core-js/test/wgs84-proj.test.mjs).
     */
    private void proj() throws IOException {
        Check check = new Check("wgs84-proj");
        MaxError forward = new MaxError("PROJ, forward", "m");
        MaxError inverse = new MaxError("PROJ, inverse", "m");
        for (Map<String, String> row : read("wgs84-proj.csv")) {
            String id = row.get("id");
            String crs = row.get("crs");
            double latitude = number(row, "latitude");
            double longitude = number(row, "longitude");
            double x = number(row, "x");
            double y = number(row, "y");
            boolean geocentric = crs.equals("EPSG:4978");
            CrsPoint geographic = geocentric
                    ? CrsPoint.geographic3D("EPSG:4979", latitude, longitude, number(row, "height"))
                    : CrsPoint.geographic("EPSG:4326", latitude, longitude);
            CrsPoint projected = geocentric
                    ? CrsPoint.geocentric(crs, x, y, number(row, "z"))
                    : CrsPoint.projected(crs, x, y);

            List<CrsPoint> results = check.attempt(id, () -> List.of(
                    CrsTransformer.transform(geographic, crs),
                    CrsTransformer.transform(projected, geographic.crs())));
            if (results == null) {
                continue;
            }
            CrsPoint there = results.get(0);
            CrsPoint back = results.get(1);
            double away = geocentric
                    ? Math.hypot(Math.hypot(there.x() - x, there.y() - y), there.z() - projected.z())
                    : Math.hypot(there.easting() - x, there.northing() - y);
            double off = ground(back.latitude(), back.longitude(), latitude, longitude);
            if (geocentric) {
                off = Math.hypot(off, back.height() - geographic.height());
            }
            forward.add(away, id);
            inverse.add(off, id);
            double tolerance = number(row, "tolerance_metres");
            if (!(away <= tolerance)) {
                check.fail(id + ": forward off by " + away + " m");
            }
            if (!(off <= tolerance)) {
                check.fail(id + ": inverse off by " + off + " m");
            }
        }
        if (check.rows != 800) {
            check.fail("wgs84-proj.csv has " + check.rows + " rows, not 800");
        }
        forward.print();
        inverse.print();
        check.finish();
    }

    private void geodesicInverse() throws IOException {
        Check check = new Check("geodesic-inverse");
        MaxError distanceError = new MaxError("geodesic inverse distance", "m");
        MaxError azimuthError = new MaxError(
                "geodesic inverse azimuth as endpoint offset (|m12| x azimuth error)", "m");
        for (Map<String, String> row : read("geodesic-wgs84.csv")) {
            String id = row.get("id");
            GeodesicResult result = check.attempt(id, () -> Geodesic.inverse(
                    new GeoPoint(number(row, "startLatitude"), number(row, "startLongitude")),
                    new GeoPoint(number(row, "endLatitude"), number(row, "endLongitude"))
            ));
            if (result == null) {
                continue;
            }
            double tolerance = number(row, "toleranceMetres");
            double distance = Math.abs(result.distanceMetres() - number(row, "distanceMetres"));
            distanceError.add(distance, id);
            if (!(distance <= tolerance)) {
                check.fail(id + ": distance off by " + distance + " m");
            }
            if (row.get("initialBearingDegrees").isEmpty()) {
                continue;
            }
            if (result.initialBearingDegrees() == null || result.finalBearingDegrees() == null) {
                check.fail(id + ": azimuth missing");
                continue;
            }
            double reducedLength = Math.abs(number(row, "reducedLengthMetres"));
            double offset = reducedLength * Math.toRadians(Math.max(
                    angularDifference(result.initialBearingDegrees(), number(row, "initialBearingDegrees")),
                    angularDifference(result.finalBearingDegrees(), number(row, "finalBearingDegrees"))
            ));
            azimuthError.add(offset, id);
            if (!(offset <= tolerance)) {
                check.fail(id + ": azimuth error moves the endpoint by " + offset + " m");
            }
        }
        distanceError.print();
        azimuthError.print();
        check.finish();
    }

    private void geodesicDirect() throws IOException {
        Check check = new Check("geodesic-direct");
        MaxError error = new MaxError("direct geodesic position", "m");
        MaxError azimuth = new MaxError("direct geodesic final azimuth", "deg");
        for (Map<String, String> row : read("geodesic-direct.csv")) {
            String id = row.get("id");
            DirectResult result = check.attempt(id, () -> Geodesic.direct(
                    new GeoPoint(number(row, "startLatitude"), number(row, "startLongitude")),
                    number(row, "initialBearingDegrees"),
                    number(row, "distanceMetres")
            ));
            if (result == null) {
                continue;
            }
            double expectedLatitude = number(row, "expectedLatitude");
            double distance = ground(
                    result.destination().latitude(),
                    result.destination().longitude(),
                    expectedLatitude,
                    number(row, "expectedLongitude")
            );
            error.add(distance, id);
            if (!(distance <= number(row, "toleranceMetres"))) {
                check.fail(id + ": off by " + distance + " m");
            }
            if (Math.abs(expectedLatitude) < 90) {
                double difference = angularDifference(
                        result.finalBearingDegrees(),
                        number(row, "expectedFinalBearingDegrees")
                );
                azimuth.add(difference, id);
                if (!(difference <= 1e-6)) {
                    check.fail(id + ": final azimuth off by " + difference + " deg");
                }
            }
        }
        error.print();
        azimuth.print();
        check.finish();
    }

    // Tolerances of the length and area columns (contracts/README.md), the
    // same as packages/core-js/test/geodesic-vector-lengths.test.mjs:
    //   arcDegrees            toleranceMetres / (a * 1 degree)
    //   reducedLengthMetres   toleranceMetres
    //   geodesicScale12/21    toleranceMetres / a
    //   areaSquareMetres      direct: AREA_FLOOR; inverse: AREA_FLOOR
    //                         + c^2 * AREA_AZIMUTH_NOISE / |m12|
    // AREA_FLOOR is 16 units in the last place of c^2 pi on the Earth; an
    // azimuth error d(alp1) moves S12 by about c^2 d(alp1), and the inverse
    // solvers fix alp1 only to about (endpoint noise) / |m12|.
    private static final double AREA_FLOOR = 0.25;
    private static final double AREA_AZIMUTH_NOISE = 1e-8;
    private static final String[] INVERSE_LENGTH_COLUMNS = {
            "arcDegrees", "reducedLengthMetres", "geodesicScale12",
            "geodesicScale21", "areaSquareMetres",
    };
    private static final String[] DIRECT_LENGTH_COLUMNS = {
            "expectedArcDegrees", "expectedReducedLengthMetres",
            "expectedGeodesicScale12", "expectedGeodesicScale21",
            "expectedAreaSquareMetres",
    };

    /**
     * Arc length, reduced length, geodesic scales and area against the
     * GeodSolve -f columns (WGS 84 and more ellipsoids of revolution),
     * and distance, azimuths and positions of the multi-ellipsoid files.
     */
    private void geodesicLengths() throws IOException {
        lengthRows("geodesic-wgs84.csv", true, false);
        lengthRows("geodesic-direct.csv", false, false);
        lengthRows("geodesic-ellipsoids.csv", true, true);
        lengthRows("geodesic-direct-ellipsoids.csv", false, true);
    }

    /**
     * The azimuth and area uncertainties an inverse result reports hold on
     * every row with a unique route: |azi - azi*| <= bearingUncertainty and
     * |S12 - S12*| <= areaUncertainty (the mirror of
     * packages/core-js/test/geodesic-uncertainty.test.mjs).
     */
    private void geodesicUncertainty() throws IOException {
        for (String file : List.of("geodesic-wgs84.csv", "geodesic-ellipsoids.csv")) {
            Check check = new Check(file + " uncertainty");
            int checked = 0;
            for (Map<String, String> row : read(file)) {
                if (row.get("initialBearingDegrees").isEmpty()) {
                    continue; // the route is not unique
                }
                String id = row.get("id");
                GeodesicResult result = check.attempt(id, () -> Geodesic.inverse(
                        new GeoPoint(number(row, "startLatitude"), number(row, "startLongitude")),
                        new GeoPoint(number(row, "endLatitude"), number(row, "endLongitude")),
                        ellipsoidOf(row)
                ));
                if (result == null || !result.azimuthDefined()) {
                    continue;
                }
                checked++;
                double azimuth = Math.max(
                        angularDifference(result.initialBearingDegrees(), number(row, "initialBearingDegrees")),
                        angularDifference(result.finalBearingDegrees(), number(row, "finalBearingDegrees")));
                if (!(azimuth <= result.bearingUncertaintyDegrees())) {
                    check.fail(id + ": azimuth off by " + azimuth + " deg > "
                            + result.bearingUncertaintyDegrees());
                }
                if (!row.get("areaSquareMetres").isEmpty()) {
                    double area = Math.abs(result.areaSquareMetres() - number(row, "areaSquareMetres"));
                    if (!(area <= result.areaUncertaintySquareMetres())) {
                        check.fail(id + ": S12 off by " + area + " m^2 > "
                                + result.areaUncertaintySquareMetres());
                    }
                }
            }
            if (checked <= 1000) {
                check.fail("only " + checked + " rows checked");
            }
            check.finish();
        }
    }

    private void lengthRows(String file, boolean inverse, boolean checkBasics)
            throws IOException {
        String prefix = file + (inverse ? " inverse" : " direct");
        Check check = new Check(prefix + " lengths");
        MaxError[] errors = {
                new MaxError(prefix + " distance", "m"),
                new MaxError(prefix + " azimuth as endpoint offset", "m"),
                new MaxError(prefix + " position", "m"),
                new MaxError(prefix + " arc length", "deg"),
                new MaxError(prefix + " reduced length", "m"),
                new MaxError(prefix + " geodesic scale", ""),
                new MaxError(prefix + " area", "m^2"),
        };
        for (Map<String, String> row : read(file)) {
            String id = row.get("id");
            Ellipsoid ellipsoid = ellipsoidOf(row);
            GeoPoint start = new GeoPoint(
                    number(row, "startLatitude"), number(row, "startLongitude"));
            double tolerance = number(row, "toleranceMetres");
            double[] actual;
            if (inverse) {
                GeodesicResult result = check.attempt(id, () -> Geodesic.inverse(
                        start,
                        new GeoPoint(number(row, "endLatitude"), number(row, "endLongitude")),
                        ellipsoid
                ));
                if (result == null) {
                    continue;
                }
                if (checkBasics) {
                    double distance = Math.abs(
                            result.distanceMetres() - number(row, "distanceMetres"));
                    errors[0].add(distance, id);
                    if (!(distance <= tolerance)) {
                        check.fail(id + ": distance off by " + distance + " m");
                    }
                    if (!row.get("initialBearingDegrees").isEmpty()) {
                        if (result.initialBearingDegrees() == null
                                || result.finalBearingDegrees() == null) {
                            check.fail(id + ": azimuth missing");
                        } else {
                            double offset = Math.abs(number(row, "reducedLengthMetres"))
                                    * Math.toRadians(Math.max(
                                    angularDifference(result.initialBearingDegrees(),
                                            number(row, "initialBearingDegrees")),
                                    angularDifference(result.finalBearingDegrees(),
                                            number(row, "finalBearingDegrees"))));
                            errors[1].add(offset, id);
                            if (!(offset <= tolerance)) {
                                check.fail(id + ": azimuth moves the endpoint by "
                                        + offset + " m");
                            }
                        }
                    }
                }
                actual = new double[]{
                        result.arcDegrees(), result.reducedLengthMetres(),
                        result.geodesicScale12(), result.geodesicScale21(),
                        result.areaSquareMetres(),
                };
            } else {
                DirectResult result = check.attempt(id, () -> Geodesic.direct(
                        start,
                        number(row, "initialBearingDegrees"),
                        number(row, "distanceMetres"),
                        ellipsoid
                ));
                if (result == null) {
                    continue;
                }
                if (checkBasics) {
                    double position = ground(
                            result.destination().latitude(),
                            result.destination().longitude(),
                            number(row, "expectedLatitude"),
                            number(row, "expectedLongitude")
                    );
                    errors[2].add(position, id);
                    if (!(position <= tolerance)) {
                        check.fail(id + ": position off by " + position + " m");
                    }
                }
                actual = new double[]{
                        result.arcDegrees(), result.reducedLengthMetres(),
                        result.geodesicScale12(), result.geodesicScale21(),
                        result.areaSquareMetres(),
                };
            }
            checkLengths(check, errors, row, ellipsoid, inverse, actual);
        }
        for (MaxError error : errors) {
            if (error.count > 0) {
                error.print();
            }
        }
        check.finish();
    }

    private static void checkLengths(
            Check check,
            MaxError[] errors,
            Map<String, String> row,
            Ellipsoid ellipsoid,
            boolean inverse,
            double[] actual
    ) {
        String id = row.get("id");
        String[] columns = inverse ? INVERSE_LENGTH_COLUMNS : DIRECT_LENGTH_COLUMNS;
        double tolerance = number(row, "toleranceMetres");
        double a = ellipsoid.semiMajorAxisMetres();
        double a12 = Math.abs(actual[0] - number(row, columns[0]));
        errors[3].add(a12, id);
        if (!(a12 <= tolerance / (a * Math.PI / 180))) {
            check.fail(id + ": a12 off by " + a12 + " deg");
        }
        double m12 = Math.abs(actual[1] - number(row, columns[1]));
        errors[4].add(m12, id);
        if (!(m12 <= tolerance)) {
            check.fail(id + ": m12 off by " + m12 + " m");
        }
        if (row.get(columns[2]).isEmpty()) {
            return; // the route is not unique: no scales, no area
        }
        for (int k = 2; k <= 3; k++) {
            double scale = Math.abs(actual[k] - number(row, columns[k]));
            errors[5].add(scale, id);
            if (!(scale <= tolerance / a)) {
                check.fail(id + ": " + columns[k] + " off by " + scale);
            }
        }
        double area = Math.abs(actual[4] - number(row, columns[4]));
        errors[6].add(area, id);
        double areaTolerance = inverse
                ? AREA_FLOOR + authalicRadiusSquared(ellipsoid) * AREA_AZIMUTH_NOISE
                / Math.abs(number(row, columns[1]))
                : AREA_FLOOR;
        if (!(area <= areaTolerance)) {
            check.fail(id + ": S12 off by " + area + " m^2 (tolerance "
                    + areaTolerance + ")");
        }
    }

    private static Ellipsoid ellipsoidOf(Map<String, String> row) {
        String id = row.get("ellipsoid");
        if (id == null) {
            return Ellipsoid.WGS84;
        }
        double a = number(row, "a");
        double f = number(row, "f");
        return new Ellipsoid(id, a, f, a * (1 - f));
    }

    private static double authalicRadiusSquared(Ellipsoid ellipsoid) {
        double a = ellipsoid.semiMajorAxisMetres();
        double f = ellipsoid.flattening();
        double b = a * (1 - f);
        double e2 = f * (2 - f);
        if (e2 == 0) {
            return a * a;
        }
        double e = Math.sqrt(Math.abs(e2));
        double ratio = e2 > 0
                ? 0.5 * Math.log((1 + e) / (1 - e)) / e
                : Math.atan(e) / e;
        return (a * a + b * b * ratio) / 2;
    }

    /**
     * The sampled GeodTest rows use the same thresholds as the full set:
     * 1e-7 m for the inverse distance, for the endpoint displacement implied
     * by an azimuth error, and for the direct end point.
     */
    private void geodesicSample() throws IOException {
        Check check = new Check("geodtest-sample");
        MaxError distanceError = new MaxError("GeodTest inverse distance", "m");
        MaxError azimuthError = new MaxError(
                "GeodTest inverse azimuth as endpoint offset (|m12| x azimuth error)", "m");
        MaxError directError = new MaxError("GeodTest direct position", "m");
        double tolerance = 1e-7;
        for (Map<String, String> row : read("geodtest-sample.csv")) {
            String id = row.get("id");
            double latitude1 = number(row, "lat1");
            double longitude1 = number(row, "lon1");
            double latitude2 = number(row, "lat2");
            double longitude2 = number(row, "lon2");
            double expectedDistance = number(row, "s12");
            GeodesicResult inverse = check.attempt(id, () -> Geodesic.inverse(
                    new GeoPoint(latitude1, longitude1),
                    new GeoPoint(latitude2, longitude2)
            ));
            if (inverse == null) {
                continue;
            }
            if (!inverse.solver().equals("karney-inverse")
                    || !inverse.algorithm().equals("ellipsoidal")) {
                check.fail(id + ": inverse labels "
                        + inverse.solver() + "/" + inverse.algorithm());
            }
            double distance = Math.abs(
                    inverse.distanceMetres() - expectedDistance
            );
            distanceError.add(distance, id);
            if (!(distance <= tolerance)) {
                check.fail(id + ": distance off by " + distance + " m");
            }
            if (inverse.initialBearingDegrees() != null) {
                double reducedLength = Math.abs(number(row, "m12"));
                double offset = reducedLength * Math.toRadians(Math.max(
                        angularDifference(
                                inverse.initialBearingDegrees(),
                                number(row, "azi1")
                        ),
                        angularDifference(
                                inverse.finalBearingDegrees(),
                                number(row, "azi2")
                        )
                ));
                azimuthError.add(offset, id);
                if (!(offset <= tolerance)) {
                    check.fail(id + ": azimuth error moves the endpoint by "
                            + offset + " m");
                }
            }

            DirectResult direct = check.attempt(id + " direct", () -> Geodesic.direct(
                    new GeoPoint(latitude1, longitude1),
                    number(row, "azi1"),
                    expectedDistance
            ));
            if (direct == null) {
                continue;
            }
            if (!direct.algorithm().equals("karney-direct")
                    || direct.iterations() != 0) {
                check.fail(id + ": direct labels "
                        + direct.algorithm() + "/" + direct.iterations());
            }
            double position = Math.hypot(
                    (direct.destination().latitude() - latitude2)
                            * METRES_PER_DEGREE,
                    longitudeDelta(
                            direct.destination().longitude(),
                            longitude2
                    ) * METRES_PER_DEGREE
                            * Math.cos(Math.toRadians(latitude2))
            );
            directError.add(position, id);
            if (!(position <= tolerance)) {
                check.fail(id + ": direct position off by " + position + " m");
            }
        }
        distanceError.print();
        azimuthError.print();
        directError.print();
        check.finish();
    }

    private void gars() throws IOException {        Check check = new Check("gars");
        MaxError centre = new MaxError("GARS centre", "deg");
        for (Map<String, String> row : read("gars.csv")) {
            String id = row.get("id");
            if (row.get("precision").equals("2")) {
                String code = check.attempt(id, () ->
                        Gars.encode(number(row, "longitude"), number(row, "latitude")));
                if (code != null && !code.equals(row.get("expected_code"))) {
                    check.fail(id + ": " + code + " != " + row.get("expected_code"));
                }
            }
            angularCentre(check, centre, id, row, () -> Gars.decode(row.get("expected_code")));
        }
        centre.print();
        check.finish();
    }

    private void georef() throws IOException {
        Check check = new Check("georef");
        MaxError centre = new MaxError("GEOREF centre", "deg");
        for (Map<String, String> row : read("georef.csv")) {
            String id = row.get("id");
            String code = check.attempt(id, () -> Georef.encode(
                    number(row, "longitude"),
                    number(row, "latitude"),
                    Integer.parseInt(row.get("precision"))
            ));
            if (code != null && !code.equals(row.get("expected_code"))) {
                check.fail(id + ": " + code + " != " + row.get("expected_code"));
            }
            angularCentre(check, centre, id, row, () -> Georef.decode(row.get("expected_code")));
        }
        centre.print();
        check.finish();
    }

    /**
     * DMS and DDM text against GeographicLib DMS::Encode at every digit count
     * the position tool offers; GeographicLib writes ':' between components
     * (the mirror of packages/core-js/test/display-formats.test.mjs).
     */
    private void displayFormats() throws IOException {
        Check check = new Check("display formats");
        for (Map<String, String> row : read("display-formats.csv")) {
            String id = row.get("id");
            boolean dms = row.get("format").equals("dms");
            CoordinateAxis axis = row.get("axis").equals("longitude") ? CoordinateAxis.LONGITUDE : CoordinateAxis.LATITUDE;
            int digits = Integer.parseInt(row.get("digits"));
            double value = number(row, "value");
            String text = check.attempt(id, () -> dms
                    ? DmsFormat.formatDms(value, axis, digits)
                    : DmsFormat.formatDdm(value, axis, digits));
            if (text == null) {
                continue;
            }
            String colon = dms
                    ? text.replaceFirst("°", ":").replaceFirst("'", ":").replaceFirst("\"", "")
                    : text.replaceFirst("°", ":").replaceFirst("'", "");
            if (!colon.equals(row.get("expected"))) {
                check.fail(id + ": " + row.get("value") + " gives " + colon + ", GeographicLib " + row.get("expected"));
            }
        }
        check.finish();
    }

    private static void angularCentre(
            Check check,
            MaxError centre,
            String id,
            Map<String, String> row,
            Supplier<AngularCell> decode
    ) {
        AngularCell cell = check.attempt(id + " decode", decode);
        if (cell == null) {
            return;
        }
        double difference = Math.max(
                Math.abs(cell.center().latitude() - number(row, "expected_center_latitude")),
                angularDifference(cell.center().longitude(), number(row, "expected_center_longitude"))
        );
        centre.add(difference, id);
        if (!(difference <= 1e-12)) {
            check.fail(id + ": centre off by " + difference + " deg");
        }
    }

    private List<Map<String, String>> read(String name) throws IOException {
        List<String> lines = Files.readAllLines(directory.resolve(name), StandardCharsets.UTF_8);
        String[] header = lines.get(0).split(",", -1);
        List<Map<String, String>> rows = new ArrayList<>();
        for (int index = 1; index < lines.size(); index++) {
            String line = lines.get(index);
            if (line.isBlank()) {
                continue;
            }
            String[] cells = line.split(",", -1);
            if (cells.length != header.length) {
                throw new AssertionError(name + " row " + (index + 1) + " has " + cells.length + " cells");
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

    private static String hemisphere(boolean north) {
        return north ? "N" : "S";
    }

    private static double longitudeDelta(double first, double second) {
        // Exact. Adding 540 and taking it away again would round a small
        // difference to a multiple of 1.1e-13 degrees, 13 nm on the ground.
        double delta = Math.IEEEremainder(first - second, 360);
        return delta == -180 ? 180 : delta;
    }

    private static double angularDifference(double actual, double expected) {
        return Math.abs(longitudeDelta(actual, expected));
    }

    /** Local spherical ground distance; good to about 1% of a small error. */
    private static double ground(
            double latitude,
            double longitude,
            double expectedLatitude,
            double expectedLongitude
    ) {
        double cosine = Math.max(0, Math.cos(Math.toRadians(expectedLatitude)));
        return Math.hypot(
                (latitude - expectedLatitude) * METRES_PER_DEGREE,
                longitudeDelta(longitude, expectedLongitude) * METRES_PER_DEGREE * cosine
        );
    }

    private final class Check {
        private final String name;
        private final List<String> failures = new ArrayList<>();
        private int rows;

        Check(String name) {
            this.name = name;
        }

        <T> T attempt(String id, Supplier<T> operation) {
            rows++;
            try {
                return operation.get();
            } catch (IllegalArgumentException | ArithmeticException error) {
                fail(id + ": threw " + error.getMessage());
                return null;
            }
        }

        void fail(String message) {
            failures.add(message);
        }

        void finish() {
            if (failures.isEmpty()) {
                System.out.println("ok " + name + " (" + rows + " rows)");
                return;
            }
            String summary = name + ": " + failures.size() + " of " + rows + " rows failed\n  "
                    + String.join("\n  ", failures.subList(0, Math.min(10, failures.size())));
            hardFailures.add(summary);
        }
    }

    private static final class MaxError {
        private final String label;
        private final String unit;
        private double value;
        private String where = "";
        private int count;

        MaxError(String label, String unit) {
            this.label = label;
            this.unit = unit;
        }

        void add(double error, String id) {
            count++;
            if (error > value) {
                value = error;
                where = id;
            }
        }

        void print() {
            System.out.println(String.format(
                    Locale.ROOT,
                    "  %s: max %.3e %s over %d rows%s",
                    label,
                    value,
                    unit,
                    count,
                    where.isEmpty() ? "" : " (" + where + ")"
            ));
        }
    }
}
