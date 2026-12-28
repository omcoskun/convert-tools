package io.github.omcoskun.converttools.coordinates.turkiye;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import io.github.omcoskun.converttools.TextInput;
import io.github.omcoskun.converttools.coordinates.core.TransverseMercator;
import io.github.omcoskun.converttools.coordinates.model.AreaOfUse;
import io.github.omcoskun.converttools.coordinates.model.CrsCatalog;
import io.github.omcoskun.converttools.coordinates.model.CrsDefinition;
import io.github.omcoskun.converttools.coordinates.model.CrsKind;
import io.github.omcoskun.converttools.coordinates.model.CrsPoint;
import io.github.omcoskun.converttools.coordinates.model.GeocentricCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeodeticCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.Geocentric;
import io.github.omcoskun.converttools.geodesy.Ellipsoid;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * The coordinate reference systems of Türkiye: TUREF and ED50 with their 3°
 * transverse Mercator zones, and ED50 / UTM.
 *
 * <ul>
 *   <li>TUREF (GRS 80): EPSG:5250 (x, y, z), 5251 (with height), 5252, 5253 to
 *       5259 (TM27 to TM45), 5269 to 5275 (zones 9 to 15, whose number leads
 *       the easting);</li>
 *   <li>ED50 (International 1924): EPSG:4230, 2319 to 2325, 2206 to 2212,
 *       23035 to 23038 (UTM);</li>
 *   <li>WGS 84: EPSG:4326, 4979 and 4978, to and from TUREF.</li>
 * </ul>
 *
 * <p>TUREF and WGS 84 are taken as equal, which is EPSG:5261 and good to 1 m.
 * ED50 is not connected with them: the published shift is good to 2 m only and
 * has to be chosen on purpose. TUREF / UTM has no EPSG code, so it is not here;
 * the codes 32635 to 32638 are WGS 84.
 *
 * <p>Parameters, names, axes and areas of use are those of the EPSG dataset
 * v13.102, as PROJ 9.9.0 {@code projinfo} prints them. The tests compare them
 * with {@code contracts/turkiye-crs.csv}.
 */
public final class TurkiyeCrs {
    // As in CrsTransformer: below this, a height that is dropped is a sign of
    // ECEF in kilometres or of 0, 0, 0.
    private static final double LOWEST_HEIGHT = -100_000; // metres

    // A corner of the area comes back from grid coordinates up to 2e-14
    // degrees outside, and one written with millimetres up to 0.5 mm.
    private static final double AREA_SLACK = 1e-8; // degrees

    // The area ends 1,800 km from the farthest central meridian. Much farther
    // out the inverse series means nothing and could give a place in Türkiye.
    private static final double GRID_WIDTH = 2_000_000; // metres

    /** Türkiye, on land and at sea: the area of use of TUREF. */
    private static final AreaOfUse AREA =
            new AreaOfUse(25.62, 34.2, 44.83, 43.45);

    private static final Pattern EPSG =
            Pattern.compile("(?:EPSG:)?0*(\\d{1,9})");
    private static final Map<Integer, Definition> DEFINITIONS = definitions();
    // The usual spelling, "EPSG:5254", is found without the pattern.
    private static final Map<String, Definition> BY_CODE =
            DEFINITIONS.values().stream().collect(Collectors.toMap(
                    definition -> definition.crs().code(),
                    Function.identity()));

    /** Every code {@link #transform} takes, ascending by number. */
    public static final List<String> CODES = DEFINITIONS.values().stream()
            .map(definition -> definition.crs().code())
            .toList();

    private TurkiyeCrs() {
    }

    /**
     * Name, kind, axes, unit, datum and area of use of a system, from the EPSG
     * dataset. {@code axes} shows EPSG's order, which is northing before
     * easting for the 3° zones; a {@link CrsPoint} is read by name.
     *
     * @throws ConvertToolsException UNSUPPORTED_CRS for a code that is not one
     *                               of {@link #CODES}
     */
    public static CrsDefinition describe(String value) {
        return find(value).crs();
    }

    /**
     * Writes a position in another system: one of the same datum, or from
     * TUREF one of WGS 84 and back. The result says whether the datum changed.
     *
     * <p>Between TUREF and WGS 84 the numbers are copied: latitude, longitude
     * and height, or x, y and z. Between x, y, z and the others this differs by
     * 0.1 mm, because the two ellipsoids do.
     *
     * <p>Three coordinates to two drops the height, two to three is refused
     * with INVALID_ARGUMENT, as in {@code CrsTransformer.transform}. Every
     * position has to lie in Türkiye (34.2 to 43.45 N, 25.62 to 44.83 E). A
     * projection takes all of it, not only its own zone. This finds a swapped
     * easting and northing, but not every mistake: latitude and longitude can
     * change places unseen when both are between 34.2 and 43.45, and the easting
     * of another zone passes where it has no zone number (EPSG:5253 to 5259,
     * 2319 to 2325), about 260 km away for the next zone. In EPSG:5269 to 5275
     * and 2206 to 2212 the easting starts with the number of the zone, and any
     * other number is refused.
     *
     * <p>The operation and the accuracy of the result describe this one call:
     * in a chain of calls, keep the largest accuracy yourself.
     *
     * @throws ConvertToolsException UNSUPPORTED_CRS for an unknown code and for
     *                               ED50 with another datum,
     *                               OUTSIDE_CRS_DOMAIN outside Türkiye
     */
    public static TurkiyeTransformation transform(
            CrsPoint point,
            String targetCrs
    ) {
        Objects.requireNonNull(point, "point");
        Definition source = find(point.crs());
        Definition target = find(targetCrs);
        requireRelatedDatums(source, target);
        requireHeight(source, target);
        GeodeticCoordinate position = position(source, point);
        requireInside(position);
        if (source.hasHeight() && !target.hasHeight()
                && position.height() < LOWEST_HEIGHT) {
            throw new ConvertToolsException(ErrorCode.OUTSIDE_CRS_DOMAIN,
                    "The point is more than 100 km below the ellipsoid, which "
                            + target.crs().code() + " cannot show. x, y and z "
                            + "are metres."
            );
        }
        boolean oneDatum = source.datum() == target.datum();
        return new TurkiyeTransformation(
                source == target ? point : write(target, point, position),
                oneDatum ? null : "EPSG:5261",
                oneDatum ? 0 : 1
        );
    }

    private static void requireRelatedDatums(
            Definition source,
            Definition target
    ) {
        if ((source.datum() == Datum.ED50) != (target.datum() == Datum.ED50)) {
            throw new ConvertToolsException(ErrorCode.UNSUPPORTED_CRS,
                    "No shift between ED50 and another datum is included ("
                            + source.crs().code() + " to "
                            + target.crs().code() + "): it is accurate to 2 m "
                            + "only and has to be chosen on purpose."
            );
        }
    }

    private static void requireHeight(Definition source, Definition target) {
        if (!source.hasHeight() && target.hasHeight()) {
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT,
                    "A position in " + source.crs().code() + " has no height, "
                            + "and " + target.crs().code() + " needs one. "
                            + "Start from "
                            + (source.datum() == Datum.WGS84
                                    ? "EPSG:4979"
                                    : "EPSG:5251")
                            + " with height 0 if that is meant."
            );
        }
    }

    private static void requireInside(GeodeticCoordinate position) {
        if (!(position.latitude() >= AREA.south() - AREA_SLACK
                && position.latitude() <= AREA.north() + AREA_SLACK
                && position.longitude() >= AREA.west() - AREA_SLACK
                && position.longitude() <= AREA.east() + AREA_SLACK)) {
            throw outside();
        }
    }

    /**
     * An easting with a zone number belongs to that zone only: under the code
     * of a neighbouring zone, half of them would be a place in Türkiye about
     * 740 km away. A zone ends 500 km from its central meridian, where the next
     * number begins.
     */
    private static void requireZoneNumber(Definition system, double easting) {
        int number = (int) (system.projection().falseEasting() / 1_000_000);
        if (number != 0 && Math.floor(easting / 1_000_000) != number) {
            throw new ConvertToolsException(ErrorCode.OUTSIDE_CRS_DOMAIN,
                    "In " + system.crs().code() + " every easting starts with "
                            + number + ", the number of the zone. Use the code "
                            + "of the zone in which the point lies."
            );
        }
    }

    private static ConvertToolsException outside() {
        return new ConvertToolsException(ErrorCode.OUTSIDE_CRS_DOMAIN,
                "The point is outside Türkiye (34.2 to 43.45 N, 25.62 to 44.83 "
                        + "E). Check the order of the numbers and the zone."
        );
    }

    /** The point on the ellipsoid of its datum, with height 0 if it has none. */
    private static GeodeticCoordinate position(
            Definition source,
            CrsPoint point
    ) {
        return switch (point.kind()) {
            case GEOGRAPHIC -> new GeodeticCoordinate(
                    point.latitude(), point.longitude(), 0);
            case GEOGRAPHIC_3D -> new GeodeticCoordinate(
                    point.latitude(), point.longitude(), point.height());
            case GEOCENTRIC -> Geocentric.ecefToGeodetic(
                    new GeocentricCoordinate(point.x(), point.y(), point.z()),
                    source.datum().ellipsoid);
            case PROJECTED -> {
                requireZoneNumber(source, point.easting());
                yield source.projection()
                        .inverse(point.easting(), point.northing());
            }
        };
    }

    private static CrsPoint write(
            Definition target,
            CrsPoint point,
            GeodeticCoordinate position
    ) {
        String code = target.crs().code();
        return switch (target.crs().kind()) {
            case GEOGRAPHIC -> CrsPoint.geographic(
                    code, position.latitude(), position.longitude());
            case GEOGRAPHIC_3D -> CrsPoint.geographic3D(
                    code,
                    position.latitude(),
                    position.longitude(),
                    position.height()
            );
            case GEOCENTRIC -> {
                if (point.kind() == CrsKind.GEOCENTRIC) {
                    yield CrsPoint.geocentric(
                            code, point.x(), point.y(), point.z());
                }
                GeocentricCoordinate result = Geocentric.geodeticToEcef(
                        position, target.datum().ellipsoid);
                yield CrsPoint.geocentric(
                        code, result.x(), result.y(), result.z());
            }
            case PROJECTED -> {
                double[] result = target.projection().forward(position);
                requireZoneNumber(target, result[0]);
                yield CrsPoint.projected(code, result[0], result[1]);
            }
        };
    }

    private static Definition find(String value) {
        Definition byCode = BY_CODE.get(value);
        if (byCode != null) {
            return byCode;
        }
        Matcher matcher = EPSG.matcher(value == null
                ? ""
                : TextInput.upperAscii(TextInput.strip(value)));
        Definition definition = matcher.matches()
                ? DEFINITIONS.get(Integer.valueOf(matcher.group(1)))
                : null;
        if (definition == null) {
            throw new ConvertToolsException(ErrorCode.UNSUPPORTED_CRS,
                    isWgs84Utm(matcher)
                            ? "EPSG:" + matcher.group(1) + " is UTM on WGS 84, "
                                    + "and TUREF / UTM has no EPSG code. Go "
                                    + "through EPSG:4326 and CrsTransformer if "
                                    + "WGS 84 is meant."
                            : "Not a code of TurkiyeCrs.CODES: " + value + "."
            );
        }
        return definition;
    }

    private static boolean isWgs84Utm(Matcher matcher) {
        if (!matcher.matches()) {
            return false;
        }
        int number = Integer.parseInt(matcher.group(1));
        return number > 32600 && number <= 32660
                || number > 32700 && number <= 32760;
    }

    private static Map<Integer, Definition> definitions() {
        Map<Integer, Definition> result = new TreeMap<>();
        for (String code : List.of("EPSG:4326", "EPSG:4978", "EPSG:4979")) {
            add(result, CrsCatalog.find(code), Datum.WGS84, null);
        }
        add(result, 5250, Datum.TUREF, "TUREF", CrsKind.GEOCENTRIC,
                "x y z", "metre", AREA, null);
        add(result, 5251, Datum.TUREF, "TUREF", CrsKind.GEOGRAPHIC_3D,
                "latitude longitude height", "degree, metre", AREA, null);
        add(result, 5252, Datum.TUREF, "TUREF", CrsKind.GEOGRAPHIC,
                "latitude longitude", "degree", AREA, null);
        // EPSG defines this one, and UTM zones 35 to 37, for all of Europe.
        add(result, 4230, Datum.ED50, "ED50", CrsKind.GEOGRAPHIC,
                "latitude longitude", "degree",
                new AreaOfUse(-16.1, 25.71, 48.61, 84.73), null);

        addThreeDegreeZones(result, Datum.TUREF, 5253, 5269);
        addThreeDegreeZones(result, Datum.ED50, 2319, 2206);

        TransverseMercator utm =
                new TransverseMercator(Datum.ED50.ellipsoid, 0.9996);
        List<AreaOfUse> areas = List.of(
                new AreaOfUse(24, 25.71, 30, 84.73),
                new AreaOfUse(30, 29.19, 36, 84.7),
                new AreaOfUse(36, 29.18, 42, 79.07),
                new AreaOfUse(42, 36.97, 44.83, 41.6)
        );
        for (int zone = 35; zone <= 38; zone++) {
            add(result, 23000 + zone, Datum.ED50, "ED50 / UTM zone " + zone + "N",
                    CrsKind.PROJECTED, "easting northing", "metre",
                    areas.get(zone - 35),
                    new Projection(utm, 6 * zone - 183, 500_000));
        }
        return result;
    }

    /**
     * Zones 9 to 15, each once with 500 000 on the central meridian (TM27 to
     * TM45) and once with the zone number before it.
     */
    private static void addThreeDegreeZones(
            Map<Integer, Definition> result,
            Datum datum,
            int firstTm,
            int firstGaussKruger
    ) {
        TransverseMercator series = new TransverseMercator(datum.ellipsoid, 1);
        List<AreaOfUse> areas = List.of(
                new AreaOfUse(25.62, 36.5, 28.5, 42.11),
                new AreaOfUse(28.5, 36.07, 31.5, 41.46),
                new AreaOfUse(31.5, 35.97, 34.5, 42.07),
                new AreaOfUse(34.5, 35.81, 37.5, 42.15),
                new AreaOfUse(37.5, 36.66, 40.5, 41.19),
                new AreaOfUse(40.5, 37.02, 43.5, 41.6),
                new AreaOfUse(43.5, 36.97, 44.83, 41.02)
        );
        for (int index = 0; index < areas.size(); index++) {
            int zone = 9 + index;
            int meridian = 3 * zone;
            add(result, firstTm + index, datum, datum + " / TM" + meridian,
                    CrsKind.PROJECTED, "northing easting", "metre",
                    areas.get(index),
                    new Projection(series, meridian, 500_000));
            add(result, firstGaussKruger + index, datum,
                    datum + " / 3-degree Gauss-Kruger zone " + zone,
                    CrsKind.PROJECTED, "northing easting", "metre",
                    areas.get(index),
                    new Projection(series, meridian, zone * 1_000_000 + 500_000));
        }
    }

    private static void add(
            Map<Integer, Definition> result,
            int number,
            Datum datum,
            String name,
            CrsKind kind,
            String axes,
            String unit,
            AreaOfUse area,
            Projection projection
    ) {
        add(result, new CrsDefinition("EPSG:" + number, name, kind,
                List.of(axes.split(" ")), unit, datum.title, area),
                datum, projection);
    }

    private static void add(
            Map<Integer, Definition> result,
            CrsDefinition crs,
            Datum datum,
            Projection projection
    ) {
        result.put(
                Integer.valueOf(crs.code().substring("EPSG:".length())),
                new Definition(crs, datum, projection)
        );
    }

    private enum Datum {
        TUREF("Turkish National Reference Frame",
                6_378_137, 1 / 298.257222101), // GRS 80
        ED50("European Datum 1950",
                6_378_388, 1.0 / 297), // International 1924
        WGS84("World Geodetic System 1984 ensemble",
                Ellipsoid.WGS84.semiMajorAxisMetres(),
                Ellipsoid.WGS84.flattening());

        private final String title;
        private final Ellipsoid ellipsoid;

        Datum(String title, double a, double f) {
            this.title = title;
            this.ellipsoid = new Ellipsoid(title, a, f, a * (1 - f));
        }
    }

    /** @param projection null for a system that is not projected */
    private record Definition(
            CrsDefinition crs,
            Datum datum,
            Projection projection
    ) {
        boolean hasHeight() {
            return crs.kind() == CrsKind.GEOCENTRIC
                    || crs.kind() == CrsKind.GEOGRAPHIC_3D;
        }
    }

    /** The false northing and the latitude of origin are 0 in every zone. */
    private record Projection(
            TransverseMercator series,
            double centralMeridian,
            double falseEasting
    ) {
        double[] forward(GeodeticCoordinate position) {
            double[] xy = series.forward(
                    centralMeridian, position.latitude(), position.longitude());
            return new double[]{xy[0] + falseEasting, xy[1]};
        }

        GeodeticCoordinate inverse(double easting, double northing) {
            double x = easting - falseEasting;
            if (Math.abs(x) > GRID_WIDTH) {
                throw outside();
            }
            double[] result = series.inverse(centralMeridian, x, northing);
            return new GeodeticCoordinate(result[0], result[1], 0);
        }
    }
}
