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
import io.github.omcoskun.converttools.coordinates.model.CoordinateResult;
import io.github.omcoskun.converttools.coordinates.model.CoordinateSource;
import io.github.omcoskun.converttools.coordinates.model.CrsDefinition;
import io.github.omcoskun.converttools.coordinates.model.CrsKind;
import io.github.omcoskun.converttools.coordinates.model.CrsPoint;
import io.github.omcoskun.converttools.coordinates.model.CrsTransformation;
import io.github.omcoskun.converttools.coordinates.model.EnuCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeocentricCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeodeticCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GridFactors;
import io.github.omcoskun.converttools.coordinates.model.NedCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.CrsTransformer;
import io.github.omcoskun.converttools.coordinates.projection.Geocentric;
import io.github.omcoskun.converttools.coordinates.projection.LocalFrame;
import io.github.omcoskun.converttools.coordinates.projection.UtmUps;
import io.github.omcoskun.converttools.coordinates.turkiye.TurkiyeCrs;
import io.github.omcoskun.converttools.coordinates.turkiye.TurkiyeTransformation;
import io.github.omcoskun.converttools.geodesy.DirectResult;
import io.github.omcoskun.converttools.geodesy.GeoPoint;
import io.github.omcoskun.converttools.geodesy.Geodesic;
import io.github.omcoskun.converttools.geodesy.GeodesicResult;
import io.github.omcoskun.converttools.units.Rational;
import io.github.omcoskun.converttools.units.UnitCatalog;
import io.github.omcoskun.converttools.units.UnitCategory;
import io.github.omcoskun.converttools.units.UnitConversion;
import io.github.omcoskun.converttools.units.UnitConverter;
import io.github.omcoskun.converttools.units.UnitDefinition;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;

/**
 * Java side of contracts/tools/parity.mjs. Reads one call a line, an operation
 * and its text arguments separated by tabs, and writes the results separated
 * by tabs, or "!" and the error code. Control and non-ASCII characters are
 * written as backslash-u escapes.
 */
public final class ParityRunner {
    private ParityRunner() {
    }

    public static void main(String[] args) throws IOException {
        BufferedReader in = new BufferedReader(
                new InputStreamReader(System.in, StandardCharsets.UTF_8));
        PrintStream out = new PrintStream(System.out, false, StandardCharsets.UTF_8);
        String line;
        while ((line = in.readLine()) != null) {
            String[] cells = line.split("\t", -1);
            for (int index = 0; index < cells.length; index++) {
                cells[index] = ErrorContractTest.unescape(cells[index]);
            }
            String result;
            try {
                result = String.join("\t", call(cells));
            } catch (ConvertToolsException error) {
                result = "!" + error.code();
            } catch (RuntimeException error) {
                result = "!!" + error.getClass().getSimpleName();
            }
            out.print(result);
            out.print('\n');
        }
        out.flush();
    }

    private static String[] call(String[] v) {
        return switch (v[0]) {
            case "dms" -> source(Coordinates.fromDms(v[1], v[2]), 5);
            case "nmea" -> source(Coordinates.fromNmea(v[1], v[2]), 5);
            case "dd" -> source(Coordinates.fromDecimalDegrees(v[1], v[2]), Integer.parseInt(v[3]));
            case "utm" -> source(Coordinates.fromUtmUps(v[1], v[2], v[3], v[4]), Integer.parseInt(v[5]));
            case "utm-text" -> source(Coordinates.fromUtmText(v[1]), Integer.parseInt(v[2]));
            case "band" -> source(Coordinates.fromUtmBand(v[1], v[2], v[3], v[4]), Integer.parseInt(v[5]));
            case "mgrs" -> source(Coordinates.fromMgrs(v[1]), Integer.parseInt(v[2]));
            case "gars" -> source(Coordinates.fromGars(v[1]), 2);
            case "georef" -> source(Coordinates.fromGeoref(v[1]), 2);
            case "encode" -> new String[]{Mgrs.encode(
                    Double.parseDouble(v[1]), Double.parseDouble(v[2]), Integer.parseInt(v[3]))};
            case "format" -> format(Double.parseDouble(v[1]), Integer.parseInt(v[2]));
            case "crs" -> {
                CrsTransformation r = CrsTransformer.transform(v[1], v[2], v[3], v[4]);
                yield new String[]{number(r.x()), number(r.y()), r.source(), r.target(),
                        "~" + r.formattedX(), "~" + r.formattedY()};
            }
            // named, mode, function, latitude, longitude, then its precision or height.
            case "named" -> named(v);
            // point, mode, source, target, names, then the coordinates.
            case "point" -> point(CrsTransformer.transform(crsPoint(v), code(v[3])));
            case "supported" -> new String[]{Boolean.toString(CrsTransformer.isSupported(code(v[1])))};
            case "describe" -> definition(CrsTransformer.describe(code(v[1])));
            // turkiye takes what point takes, turkiye-describe a code.
            case "turkiye" -> {
                TurkiyeTransformation r = TurkiyeCrs.transform(crsPoint(v), code(v[3]));
                String[] cells = point(r.point());
                String[] result = Arrays.copyOf(cells, cells.length + 2);
                result[cells.length] = String.valueOf(r.operation());
                result[cells.length + 1] = number(r.accuracyMetres());
                yield result;
            }
            case "turkiye-describe" -> definition(TurkiyeCrs.describe(code(v[1])));
            // factors, mode, latitude, longitude, and the zone or nothing.
            case "factors" -> {
                CoordinatePoint point = new CoordinatePoint(degrees(v[1], v[2]), degrees(v[1], v[3]));
                GridFactors r = v[4].isEmpty()
                        ? UtmUps.gridFactors(point)
                        : UtmUps.gridFactors(point, Integer.parseInt(v[4]));
                yield new String[]{Integer.toString(r.zone()), Boolean.toString(r.north()),
                        number(r.convergenceDegrees()), number(r.scale())};
            }
            // frame, mode, method, the origin, then the three coordinates.
            case "frame" -> frame(v);
            case "ecef" -> cartesian(Geocentric.geodeticToEcef(v[1], v[2], v[3]));
            case "geodetic" -> geodetic(Geocentric.ecefToGeodetic(v[1], v[2], v[3]));
            case "units" -> {
                UnitConversion r = UnitConverter.convert(v[1], v[2], v[3], v[4], Integer.parseInt(v[5]));
                yield new String[]{r.value(), Boolean.toString(r.exactDecimal()), Boolean.toString(r.rounded()),
                        fraction(r.exactValue()), fraction(r.exactMetres()), fraction(r.exactFactor()),
                        r.factor(), r.from().symbol(), r.to().symbol()};
            }
            case "inverse" -> {
                GeodesicResult r = Geodesic.inverse(point(v[1], v[2]), point(v[3], v[4]));
                yield new String[]{number(r.distanceMetres())};
            }
            case "direct" -> {
                DirectResult r = Geodesic.direct(
                        point(v[1], v[2]), Double.parseDouble(v[3]), Double.parseDouble(v[4]));
                yield new String[]{number(r.destination().latitude()), number(r.destination().longitude())};
            }
            // list, name: the codes or units, in their order.
            case "list" -> list(v[1]).toArray(String[]::new);
            default -> throw new IllegalStateException("unknown operation " + v[0]);
        };
    }

    private static List<String> list(String name) {
        return switch (name) {
            case "crs codes" -> CrsTransformer.SUPPORTED_CRS_CODES;
            case "turkiye codes" -> TurkiyeCrs.CODES;
            case "categories" -> UnitCatalog.categories().stream().map(UnitCategory::id).toList();
            default -> UnitCatalog.category(name.replace("units of ", "")).units().stream()
                    .map(UnitDefinition::id).toList();
        };
    }

    private static String fraction(Rational value) {
        return value == null ? "null" : value.numerator() + "/" + value.denominator();
    }

    private static String code(String cell) {
        return cell.equals("<nothing>") ? null : cell;
    }

    private static String[] definition(CrsDefinition r) {
        return new String[]{r.code(), r.name(), kind(r.kind()), String.join(",", r.axes()),
                r.unit(), r.datum(), number(r.areaOfUse().west()), number(r.areaOfUse().south()),
                number(r.areaOfUse().east()), number(r.areaOfUse().north())};
    }

    private static String[] frame(String[] v) {
        LocalFrame frame = LocalFrame.at(new GeodeticCoordinate(
                degrees(v[1], v[3]), degrees(v[1], v[4]), metres(v[1], v[5])));
        boolean fromDegrees = v[2].equals("toEnu") || v[2].equals("toNed");
        double a = fromDegrees ? degrees(v[1], v[6]) : metres(v[1], v[6]);
        double b = fromDegrees ? degrees(v[1], v[7]) : metres(v[1], v[7]);
        double c = metres(v[1], v[8]);
        return switch (v[2]) {
            case "toEnu" -> enu(frame.toEnu(new GeodeticCoordinate(a, b, c)));
            case "toNed" -> ned(frame.toNed(new GeodeticCoordinate(a, b, c)));
            case "fromEnu" -> geodetic(frame.fromEnu(new EnuCoordinate(a, b, c)));
            case "fromNed" -> geodetic(frame.fromNed(new NedCoordinate(a, b, c)));
            case "ecefToEnu" -> enu(frame.ecefToEnu(new GeocentricCoordinate(a, b, c)));
            case "ecefToNed" -> ned(frame.ecefToNed(new GeocentricCoordinate(a, b, c)));
            case "enuToEcef" -> cartesian(frame.enuToEcef(new EnuCoordinate(a, b, c)));
            case "nedToEcef" -> cartesian(frame.nedToEcef(new NedCoordinate(a, b, c)));
            default -> throw new IllegalStateException("unknown method " + v[2]);
        };
    }

    private static String[] enu(EnuCoordinate r) {
        return new String[]{number(r.east()), number(r.north()), number(r.up())};
    }

    private static String[] ned(NedCoordinate r) {
        return new String[]{number(r.north()), number(r.east()), number(r.down())};
    }

    private static String[] geodetic(GeodeticCoordinate r) {
        return new String[]{number(r.latitude()), number(r.longitude()), number(r.height())};
    }

    private static String kind(CrsKind kind) {
        return switch (kind) {
            case GEOGRAPHIC -> "geographic";
            case GEOGRAPHIC_3D -> "geographic3D";
            case GEOCENTRIC -> "geocentric";
            case PROJECTED -> "projected";
        };
    }

    /** The mode says whether the cell is text for the parser or a double. */
    private static double degrees(String mode, String cell) {
        return mode.equals("number") ? Double.parseDouble(cell) : CoordinateMath.parseNumber(cell, "Degrees");
    }

    private static double metres(String mode, String cell) {
        return mode.equals("number") ? Double.parseDouble(cell) : CoordinateMath.parseMetres(cell, "Metres");
    }

    private static String[] named(String[] v) {
        double latitude = degrees(v[1], v[3]);
        double longitude = degrees(v[1], v[4]);
        if (v[2].equals("ecef-with-height")) {
            return cartesian(Geocentric.geodeticToEcef(
                    new GeodeticCoordinate(latitude, longitude, metres(v[1], v[5]))));
        }
        CoordinatePoint point = new CoordinatePoint(latitude, longitude);
        return switch (v[2]) {
            case "mgrs" -> new String[]{Mgrs.encode(point, Integer.parseInt(v[5]))};
            case "gars" -> new String[]{Gars.encode(point)};
            case "georef" -> new String[]{Georef.encode(point, Integer.parseInt(v[5]))};
            case "utm" -> {
                GridCoordinate r = UtmUps.forward(point);
                yield new String[]{Integer.toString(r.zone()), Boolean.toString(r.north()),
                        number(r.easting()), number(r.northing())};
            }
            case "ecef" -> cartesian(Geocentric.geodeticToEcef(point));
            default -> throw new IllegalStateException("unknown function " + v[2]);
        };
    }

    private static String[] cartesian(GeocentricCoordinate r) {
        return new String[]{number(r.x()), number(r.y()), number(r.z())};
    }

    /**
     * The names choose the factory. It is called with zeros first, so that a
     * wrong code or kind is reported before a wrong number, as in JavaScript,
     * where one call takes the text of all of them.
     */
    private static CrsPoint crsPoint(String[] v) {
        String mode = v[1];
        String crs = code(v[2]);
        switch (v[4]) {
            case "latitude,longitude" -> {
                CrsPoint.geographic(crs, 0, 0);
                return CrsPoint.geographic(crs, degrees(mode, v[5]), degrees(mode, v[6]));
            }
            case "latitude,longitude,height" -> {
                CrsPoint.geographic3D(crs, 0, 0, 0);
                return CrsPoint.geographic3D(
                        crs, degrees(mode, v[5]), degrees(mode, v[6]), metres(mode, v[7]));
            }
            case "x,y,z" -> {
                CrsPoint.geocentric(crs, 0, 0, 0);
                return CrsPoint.geocentric(
                        crs, metres(mode, v[5]), metres(mode, v[6]), metres(mode, v[7]));
            }
            case "easting,northing" -> {
                CrsPoint.projected(crs, 0, 0);
                return CrsPoint.projected(crs, metres(mode, v[5]), metres(mode, v[6]));
            }
            default -> throw new IllegalStateException("no factory for " + v[4]);
        }
    }

    private static String[] point(CrsPoint point) {
        return switch (point.kind()) {
            case GEOGRAPHIC -> new String[]{point.crs(), "latitude,longitude",
                    number(point.latitude()), number(point.longitude())};
            case GEOGRAPHIC_3D -> new String[]{point.crs(), "latitude,longitude,height",
                    number(point.latitude()), number(point.longitude()), number(point.height())};
            case GEOCENTRIC -> new String[]{point.crs(), "x,y,z",
                    number(point.x()), number(point.y()), number(point.z())};
            case PROJECTED -> new String[]{point.crs(), "easting,northing",
                    number(point.easting()), number(point.northing())};
        };
    }

    private static GeoPoint point(String latitude, String longitude) {
        return new GeoPoint(Double.parseDouble(latitude), Double.parseDouble(longitude));
    }

    private static String[] format(double value, int digits) {
        return new String[]{
                DmsFormat.formatDms(value, CoordinateAxis.LONGITUDE, digits),
                DmsFormat.formatDdm(value, CoordinateAxis.LONGITUDE, digits),
                NmeaFormat.formatNmea(value, CoordinateAxis.LONGITUDE, digits)
        };
    }

    private static String[] source(CoordinateSource source, int precision) {
        CoordinateResult r = Coordinates.results(source, precision);
        return new String[]{
                number(source.point().latitude()), number(source.point().longitude()),
                r.dd(), r.dms(), r.ddm(), r.mgrs(), r.utmUps(), r.gars(), r.georef(),
                Boolean.toString(r.mgrsFinerThanSource()), Mgrs.encode(source, precision)
        };
    }

    /** Marked with "=" so that the reader compares it as a number. */
    private static String number(double value) {
        return "=" + value;
    }
}
