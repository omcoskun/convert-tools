package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.Coordinates;
import io.github.omcoskun.converttools.coordinates.core.CoordinateMath;
import io.github.omcoskun.converttools.coordinates.format.CoordinateAxis;
import io.github.omcoskun.converttools.coordinates.format.DmsFormat;
import io.github.omcoskun.converttools.coordinates.format.NmeaFormat;
import io.github.omcoskun.converttools.coordinates.grid.Gars;
import io.github.omcoskun.converttools.coordinates.grid.Georef;
import io.github.omcoskun.converttools.coordinates.grid.Mgrs;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;
import io.github.omcoskun.converttools.coordinates.model.CoordinateSource;
import io.github.omcoskun.converttools.coordinates.model.CrsPoint;
import io.github.omcoskun.converttools.coordinates.model.EnuCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeodeticCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.CrsTransformer;
import io.github.omcoskun.converttools.coordinates.projection.Geocentric;
import io.github.omcoskun.converttools.coordinates.projection.LocalFrame;
import io.github.omcoskun.converttools.coordinates.projection.UtmUps;
import io.github.omcoskun.converttools.coordinates.turkiye.TurkiyeCrs;
import io.github.omcoskun.converttools.geodesy.Ellipsoid;
import io.github.omcoskun.converttools.geodesy.GeoPoint;
import io.github.omcoskun.converttools.geodesy.Geodesic;
import io.github.omcoskun.converttools.geodesy.TriaxialGeodesic;
import io.github.omcoskun.converttools.units.LengthConverter;
import io.github.omcoskun.converttools.units.UnitConverter;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.function.Supplier;

/**
 * The library keeps no state between calls: the same calls made by many
 * threads at once give, character for character, what one thread gets. The
 * threads run first, so the first use of every class is also theirs.
 */
public final class ThreadSafetyTest {
    private static final int THREADS = 16;
    private static final int POINTS = 400;

    private ThreadSafetyTest() {
    }

    public static void main(String[] args) throws InterruptedException, ExecutionException {
        List<Supplier<?>> calls = calls();
        List<String[]> parallel = runAtOnce(calls);
        String[] alone = new String[calls.size()];
        int errors = 0;
        for (int index = 0; index < alone.length; index++) {
            alone[index] = outcome(calls.get(index));
            errors += alone[index].startsWith("!") ? 1 : 0;
        }
        check(errors > 0 && errors < alone.length / 4, "errors in the sample: " + errors);
        for (String[] results : parallel) {
            for (int index = 0; index < alone.length; index++) {
                check(results[index].equals(alone[index]), "call " + index + " in many threads: "
                        + results[index] + "\n  in one thread: " + alone[index]);
            }
        }
        System.out.println("Java thread safety tests passed.");
    }

    /** Every thread makes all calls, each starting at another place in the list. */
    private static List<String[]> runAtOnce(List<Supplier<?>> calls)
            throws InterruptedException, ExecutionException {
        ExecutorService executor = Executors.newFixedThreadPool(THREADS);
        try {
            CyclicBarrier start = new CyclicBarrier(THREADS);
            List<Future<String[]>> running = new ArrayList<>();
            for (int thread = 0; thread < THREADS; thread++) {
                int offset = thread * 7;
                Callable<String[]> task = () -> {
                    String[] results = new String[calls.size()];
                    start.await();
                    for (int step = 0; step < results.length; step++) {
                        int index = (step + offset) % results.length;
                        results[index] = outcome(calls.get(index));
                    }
                    return results;
                };
                running.add(executor.submit(task));
            }
            List<String[]> results = new ArrayList<>();
            for (Future<String[]> future : running) {
                results.add(future.get());
            }
            return results;
        } finally {
            executor.shutdownNow();
        }
    }

    private static List<Supplier<?>> calls() {
        Random random = new Random(11);
        List<Supplier<?>> calls = new ArrayList<>();
        TriaxialGeodesic.Axes axes = new TriaxialGeodesic.Axes(6378172, 6378102, 6356752);
        Ellipsoid sphere = new Ellipsoid("sphere", 6371000, 0, 6371000);
        LocalFrame shared = LocalFrame.at(new GeodeticCoordinate(39.9, 32.8, 900));
        for (int index = 0; index < POINTS; index++) {
            double latitude = random.nextDouble() * 180 - 90;
            double longitude = random.nextDouble() * 360 - 180;
            double latitude2 = random.nextDouble() * 180 - 90;
            double longitude2 = random.nextDouble() * 360 - 180;
            double height = random.nextDouble() * 10000;
            double azimuth = random.nextDouble() * 360 - 180;
            double distance = random.nextDouble() * 1.9e7;
            int precision = random.nextInt(6);
            CoordinatePoint point = new CoordinatePoint(latitude, longitude);
            String latitudeText = Double.toString(latitude);
            String longitudeText = Double.toString(longitude);

            calls.add(() -> Coordinates.results(
                    Coordinates.fromDecimalDegrees(latitudeText, longitudeText), precision));
            calls.add(() -> Coordinates.fromDms(
                    DmsFormat.formatDms(latitude, CoordinateAxis.LATITUDE),
                    DmsFormat.formatDms(longitude, CoordinateAxis.LONGITUDE)));
            calls.add(() -> Coordinates.fromNmea(
                    NmeaFormat.formatNmea(latitude, CoordinateAxis.LATITUDE),
                    NmeaFormat.formatNmea(longitude, CoordinateAxis.LONGITUDE)));
            calls.add(() -> {
                GridCoordinate grid = UtmUps.forward(point);
                CoordinateSource source = Coordinates.fromUtmUps(
                        Integer.toString(grid.zone()), grid.north() ? "north" : "south",
                        String.format(Locale.ROOT, "%.3f", grid.easting()),
                        String.format(Locale.ROOT, "%.3f", grid.northing()));
                return Mgrs.encode(source, precision) + " " + source;
            });
            calls.add(() -> Coordinates.fromMgrs(Mgrs.encode(point, precision)));
            calls.add(() -> Coordinates.fromGars(Coordinates.results(point, 0).gars()));
            calls.add(() -> Coordinates.fromGeoref(Coordinates.results(point, 0).georef()));

            // Fails for points outside the target, which has to be the same too.
            CrsPoint raised = CrsPoint.geographic3D("EPSG:4979", latitude, longitude, height);
            String target = CrsTransformer.SUPPORTED_CRS_CODES.get(
                    random.nextInt(CrsTransformer.SUPPORTED_CRS_CODES.size()));
            calls.add(() -> CrsTransformer.transform(raised, target));
            calls.add(() -> CrsTransformer.describe(target));
            calls.add(() -> CrsTransformer.transform("4326", "3857", longitudeText, latitudeText));
            calls.add(() -> {
                var ecef = Geocentric.geodeticToEcef(latitude, longitude, height);
                return ecef + " " + Geocentric.ecefToGeodetic(ecef.x(), ecef.y(), ecef.z());
            });

            calls.add(() -> UtmUps.gridFactors(point) + " " + UtmUps.gridFactors(
                    point, UtmUps.standardUtmZone(latitude, longitude)));
            calls.add(() -> shared.toEnu(new GeodeticCoordinate(latitude, longitude, height)) + " "
                    + shared.fromEnu(new EnuCoordinate(distance / 1000, azimuth, height)));
            calls.add(() -> LocalFrame.at(new GeodeticCoordinate(latitude, longitude, height))
                    .toNed(new GeodeticCoordinate(latitude2, longitude2, 0)));
            // Pairs of ED50 and another datum fail.
            CrsPoint inTurkiye = CrsPoint.geographic3D(
                    "EPSG:5251", 36 + 6 * random.nextDouble(), 26 + 18 * random.nextDouble(), height);
            String turkish = TurkiyeCrs.CODES.get(random.nextInt(TurkiyeCrs.CODES.size()));
            calls.add(() -> TurkiyeCrs.transform(inTurkiye, turkish));
            calls.add(() -> TurkiyeCrs.transform(
                    TurkiyeCrs.transform(inTurkiye, "EPSG:5254").point(), "EPSG:5275"));
            calls.add(() -> TurkiyeCrs.describe(turkish));

            GeoPoint start = new GeoPoint(latitude, longitude);
            GeoPoint end = new GeoPoint(latitude2, longitude2);
            calls.add(() -> Geodesic.inverse(start, end));
            calls.add(() -> Geodesic.inverse(start, end, sphere));
            calls.add(() -> Geodesic.direct(start, azimuth, distance));
            calls.add(() -> Geodesic.direct(start, azimuth, distance, sphere));
            calls.add(() -> Mgrs.format(Mgrs.encode(point, precision)) + " "
                    + Georef.encode(point, 2 + precision) + " " + Gars.encode(point));
            calls.add(() -> CoordinateMath.fixed(latitude * distance, precision) + " "
                    + CoordinateMath.fixed(longitude * 1e30, precision));
            calls.add(() -> LengthConverter.convert(latitudeText, "nautical-mile", "foot", 24));
            calls.add(() -> UnitConverter.convert(longitudeText, "length", "metre", "mile", 24));
            calls.add(() -> UnitConverter.convert(longitudeText, "angle", "degree", "nato-mil", 24));
            if (index % 20 == 0) {
                calls.add(() -> Geodesic.samplePath(start, end, 500000, 200));
                calls.add(() -> Geodesic.samplePath(start, end, 500000, 200, sphere));
                calls.add(() -> Geodesic.measurePolyline(List.of(start, end, new GeoPoint(0, 0))));
                TriaxialGeodesic.Point from = new TriaxialGeodesic.Point(latitude, longitude);
                TriaxialGeodesic.Point to = new TriaxialGeodesic.Point(latitude2, longitude2);
                calls.add(() -> TriaxialGeodesic.inverse(from, to, axes));
                calls.add(() -> TriaxialGeodesic.direct(from, azimuth, distance, axes));
            }
        }
        return calls;
    }

    /** The text of a record holds every bit of its numbers. */
    private static String outcome(Supplier<?> call) {
        try {
            return call.get().toString();
        } catch (ConvertToolsException error) {
            return "!" + error.code();
        }
    }

    private static void check(boolean condition, String message) {
        if (!condition) {
            throw new AssertionError(message);
        }
    }
}
