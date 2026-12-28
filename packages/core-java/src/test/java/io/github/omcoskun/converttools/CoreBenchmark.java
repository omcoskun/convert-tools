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
import io.github.omcoskun.converttools.coordinates.model.CrsPoint;
import io.github.omcoskun.converttools.coordinates.model.GeocentricCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.CrsTransformer;
import io.github.omcoskun.converttools.coordinates.projection.Geocentric;
import io.github.omcoskun.converttools.coordinates.projection.UtmUps;
import io.github.omcoskun.converttools.coordinates.turkiye.TurkiyeCrs;
import io.github.omcoskun.converttools.geodesy.GeoPoint;
import io.github.omcoskun.converttools.geodesy.Geodesic;
import io.github.omcoskun.converttools.units.UnitConverter;

import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Random;
import java.util.function.IntFunction;

/**
 * How long the main calls take, in nanoseconds: the median of nine rounds over
 * the same random points. Not a test and not part of {@code npm run test:java}.
 *
 * <pre>
 * npm run test:java
 * java -cp build/java-contract io.github.omcoskun.converttools.CoreBenchmark
 * </pre>
 *
 * With the compiled main classes of another version, for example of the last
 * commit, both are measured in turn in the same process. "-" stands for a call
 * that the other version does not have. The ratio is worth more than the times,
 * which depend on the machine and its load:
 *
 * <pre>
 * mkdir -p build/old/src build/old/classes
 * git archive HEAD packages/core-java/src/main | tar -x -C build/old/src
 * javac -d build/old/classes $(find build/old/src -name '*.java')
 * java -cp build/java-contract io.github.omcoskun.converttools.CoreBenchmark build/old/classes
 * </pre>
 */
public final class CoreBenchmark {
    private static final int INPUTS = 1024;
    private static final int ROUNDS = 9;
    private static final long ROUND_NANOSECONDS = 40_000_000;

    private CoreBenchmark() {
    }

    public static void main(String[] args) throws ReflectiveOperationException, IOException {
        Map<String, IntFunction<Object>> now = calls();
        if (args.length == 0) {
            now.forEach((name, call) -> print(name, medians(List.of(call))));
            return;
        }
        try (URLClassLoader loader = new OtherVersion(Path.of(args[0]).toUri().toURL())) {
            // Both sides are plain JDK types, so they can be used from here.
            @SuppressWarnings("unchecked")
            Map<String, IntFunction<Object>> old = (Map<String, IntFunction<Object>>) loader
                    .loadClass(CoreBenchmark.class.getName()).getMethod("calls").invoke(null);
            System.out.printf(Locale.ROOT, "%-34s%12s%12s%8s%n", "nanoseconds", "old", "now", "ratio");
            now.forEach((name, call) -> print(name, exists(old.get(name))
                    ? medians(List.of(old.get(name), call))
                    : new double[] {Double.NaN, medians(List.of(call))[0]}));
        }
    }

    /**
     * Loads this benchmark again, on top of the other version. Every other class
     * comes from that version only: a class it lacks must stay missing.
     */
    private static final class OtherVersion extends URLClassLoader {
        OtherVersion(URL classes) {
            super(new URL[] {classes}, null);
        }

        @Override
        protected Class<?> findClass(String name) throws ClassNotFoundException {
            if (!name.startsWith(CoreBenchmark.class.getName())) {
                return super.findClass(name);
            }
            String path = "/" + name.replace('.', '/') + ".class";
            try (InputStream file = CoreBenchmark.class.getResourceAsStream(path)) {
                byte[] bytes = file.readAllBytes();
                return defineClass(name, bytes, 0, bytes.length);
            } catch (IOException error) {
                throw new ClassNotFoundException(name, error);
            }
        }
    }

    private static boolean exists(IntFunction<Object> call) {
        try {
            call.apply(0);
            return true;
        } catch (LinkageError missing) {
            return false;
        }
    }

    private static void print(String name, double[] nanoseconds) {
        StringBuilder line = new StringBuilder(String.format(Locale.ROOT, "%-34s", name));
        for (double value : nanoseconds) {
            line.append(cell("%12.1f", value));
        }
        if (nanoseconds.length == 2) {
            line.append(cell("%8.2f", nanoseconds[0] / nanoseconds[1]));
        }
        System.out.println(line);
    }

    private static String cell(String format, double value) {
        String text = String.format(Locale.ROOT, format, value);
        return Double.isNaN(value) ? text.replace("NaN", "  -") : text;
    }

    private static double[] medians(List<IntFunction<Object>> versions) {
        double[][] times = new double[versions.size()][ROUNDS];
        for (int round = -3; round < ROUNDS; round++) {
            for (int version = 0; version < times.length; version++) {
                double time = nanosecondsPerCall(versions.get(version));
                if (round >= 0) { // the first rounds only warm up
                    times[version][round] = time;
                }
            }
        }
        return Arrays.stream(times).mapToDouble(rounds -> {
            Arrays.sort(rounds);
            return rounds[ROUNDS / 2];
        }).toArray();
    }

    private static double nanosecondsPerCall(IntFunction<Object> call) {
        long start = System.nanoTime();
        long calls = 0;
        long elapsed;
        do {
            for (int index = 0; index < 64; index++) {
                // Used, so that the compiler cannot leave the call out.
                Objects.requireNonNull(call.apply((int) (calls++ % INPUTS)));
            }
            elapsed = System.nanoTime() - start;
        } while (elapsed < ROUND_NANOSECONDS);
        return (double) elapsed / calls;
    }

    /** The measured calls by name; each takes the number of a point. */
    public static Map<String, IntFunction<Object>> calls() {
        Random random = new Random(7);
        CoordinatePoint[] points = new CoordinatePoint[INPUTS];
        CoordinatePoint[] inTurkiye = new CoordinatePoint[INPUTS];
        GeoPoint[] geoPoints = new GeoPoint[INPUTS];
        for (int index = 0; index < INPUTS; index++) {
            points[index] = new CoordinatePoint(random.nextDouble() * 160 - 78, random.nextDouble() * 360 - 180);
            inTurkiye[index] = new CoordinatePoint(36 + 6 * random.nextDouble(), 26 + 18 * random.nextDouble());
            geoPoints[index] = new GeoPoint(points[index].latitude(), points[index].longitude());
        }
        String[] dms = new String[INPUTS];
        String[] mgrs = new String[INPUTS];
        String[] latitudes = new String[INPUTS];
        String[] longitudes = new String[INPUTS];
        GridCoordinate[] grids = new GridCoordinate[INPUTS];
        String[] utmCodes = new String[INPUTS];
        GeocentricCoordinate[] geocentric = new GeocentricCoordinate[INPUTS];
        List<List<GeoPoint>> lines = new ArrayList<>();
        for (int index = 0; index < INPUTS; index++) {
            CoordinatePoint point = points[index];
            dms[index] = DmsFormat.formatDms(point.longitude(), CoordinateAxis.LONGITUDE);
            mgrs[index] = Mgrs.encode(point);
            latitudes[index] = Double.toString(point.latitude());
            longitudes[index] = Double.toString(point.longitude());
            grids[index] = UtmUps.forward(point.latitude(), point.longitude());
            utmCodes[index] = "EPSG:" + ((grids[index].north() ? 32600 : 32700) + grids[index].zone());
            geocentric[index] = Geocentric.geodeticToEcef(point.latitude(), point.longitude(), 1000);
            lines.add(List.of(geoPoints[index], geoPoints[(index + 1) % INPUTS], geoPoints[(index + 2) % INPUTS]));
        }

        Map<String, IntFunction<Object>> calls = new LinkedHashMap<>();
        calls.put("Coordinates.results", i -> Coordinates.results(points[i], 5));
        calls.put("CoordinateMath.fixed, 10 digits", i -> CoordinateMath.fixed(points[i].longitude(), 10));
        calls.put("DmsFormat.formatDms", i -> DmsFormat.formatDms(points[i].latitude(), CoordinateAxis.LATITUDE));
        calls.put("DmsFormat.formatDdm", i -> DmsFormat.formatDdm(points[i].latitude(), CoordinateAxis.LATITUDE));
        calls.put("NmeaFormat.formatNmea", i -> NmeaFormat.formatNmea(points[i].latitude(), CoordinateAxis.LATITUDE));
        calls.put("Mgrs.encode", i -> Mgrs.encode(points[i]));
        calls.put("Gars.encode", i -> Gars.encode(points[i]));
        calls.put("Georef.encode", i -> Georef.encode(points[i]));
        calls.put("Mgrs.format", i -> Mgrs.format(mgrs[i]));
        calls.put("DmsFormat.parse", i -> DmsFormat.parse(dms[i], CoordinateAxis.LONGITUDE));
        calls.put("Mgrs.decode", i -> Mgrs.decode(mgrs[i]));
        calls.put("CoordinateMath.parseNumber", i -> CoordinateMath.parseNumber(longitudes[i], "x"));
        calls.put("UtmUps.forward", i -> UtmUps.forward(points[i].latitude(), points[i].longitude()));
        calls.put("UtmUps.inverse", i -> UtmUps.inverse(
                grids[i].zone(), grids[i].north(), grids[i].easting(), grids[i].northing()));
        calls.put("Geocentric.ecefToGeodetic", i -> Geocentric.ecefToGeodetic(
                geocentric[i].x(), geocentric[i].y(), geocentric[i].z()));
        calls.put("CrsTransformer.transform, 4 texts", i -> CrsTransformer.transform(
                "EPSG:4326", "EPSG:3857", longitudes[i], latitudes[i]));
        calls.put("CrsTransformer.transform, point", i -> CrsTransformer.transform(
                CrsPoint.projected(utmCodes[i], grids[i].easting(), grids[i].northing()), "EPSG:4326"));
        calls.put("TurkiyeCrs.transform", i -> TurkiyeCrs.transform(
                CrsPoint.geographic("EPSG:5252", inTurkiye[i].latitude(), inTurkiye[i].longitude()), "EPSG:5254"));
        calls.put("UnitConverter.convert", i -> UnitConverter.convert(
                longitudes[i], "length", "foot", "kilometre", 6));
        calls.put("Geodesic.inverse", i -> Geodesic.inverse(geoPoints[i], geoPoints[(i + 1) % INPUTS]));
        calls.put("Geodesic.direct", i -> Geodesic.direct(geoPoints[i], points[i].longitude(), 1e6));
        calls.put("Geodesic.measurePolyline, 3 points", i -> Geodesic.measurePolyline(lines.get(i)));
        calls.put("Geodesic.samplePath, 101 points", i -> Geodesic.samplePath(
                geoPoints[i], geoPoints[(i + 1) % INPUTS], 1, 101));
        return calls;
    }
}
