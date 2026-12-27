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
import io.github.omcoskun.converttools.coordinates.model.GeocentricCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeodeticCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.CrsTransformer;
import io.github.omcoskun.converttools.coordinates.projection.Geocentric;
import io.github.omcoskun.converttools.coordinates.projection.UtmUps;
import io.github.omcoskun.converttools.geodesy.DirectResult;
import io.github.omcoskun.converttools.geodesy.GeoPoint;
import io.github.omcoskun.converttools.geodesy.Geodesic;
import io.github.omcoskun.converttools.geodesy.GeodesicResult;
import io.github.omcoskun.converttools.units.UnitConversion;
import io.github.omcoskun.converttools.units.UnitConverter;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;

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
            case "describe" -> {
                CrsDefinition r = CrsTransformer.describe(code(v[1]));
                yield new String[]{r.code(), r.name(), kind(r.kind()), String.join(",", r.axes()),
                        r.unit(), r.datum(), number(r.areaOfUse().west()), number(r.areaOfUse().south()),
                        number(r.areaOfUse().east()), number(r.areaOfUse().north())};
            }
            case "ecef" -> cartesian(Geocentric.geodeticToEcef(v[1], v[2], v[3]));
            case "geodetic" -> {
                GeodeticCoordinate r = Geocentric.ecefToGeodetic(v[1], v[2], v[3]);
                yield new String[]{number(r.latitude()), number(r.longitude()), number(r.height())};
            }
            case "units" -> {
                UnitConversion r = UnitConverter.convert(v[1], v[2], v[3], v[4], Integer.parseInt(v[5]));
                yield new String[]{r.value(), Boolean.toString(r.exactDecimal()), Boolean.toString(r.rounded())};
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
            default -> throw new IllegalStateException("unknown operation " + v[0]);
        };
    }

    private static String code(String cell) {
        return cell.equals("<nothing>") ? null : cell;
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
