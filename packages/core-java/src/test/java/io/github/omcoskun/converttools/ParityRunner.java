package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.Coordinates;
import io.github.omcoskun.converttools.coordinates.format.CoordinateAxis;
import io.github.omcoskun.converttools.coordinates.format.DmsFormat;
import io.github.omcoskun.converttools.coordinates.format.NmeaFormat;
import io.github.omcoskun.converttools.coordinates.grid.Mgrs;
import io.github.omcoskun.converttools.coordinates.model.CoordinateResult;
import io.github.omcoskun.converttools.coordinates.model.CoordinateSource;
import io.github.omcoskun.converttools.coordinates.model.CrsTransformation;
import io.github.omcoskun.converttools.coordinates.model.GeocentricCoordinate;
import io.github.omcoskun.converttools.coordinates.model.GeodeticCoordinate;
import io.github.omcoskun.converttools.coordinates.projection.CrsTransformer;
import io.github.omcoskun.converttools.coordinates.projection.Geocentric;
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
            case "ecef" -> {
                GeocentricCoordinate r = Geocentric.geodeticToEcef(v[1], v[2], v[3]);
                yield new String[]{number(r.x()), number(r.y()), number(r.z())};
            }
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
                Boolean.toString(r.mgrsFinerThanSource())
        };
    }

    /** Marked with "=" so that the reader compares it as a number. */
    private static String number(double value) {
        return "=" + value;
    }
}
