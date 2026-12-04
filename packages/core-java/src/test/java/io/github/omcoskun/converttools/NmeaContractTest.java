package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.Coordinates;
import io.github.omcoskun.converttools.coordinates.format.CoordinateAxis;
import io.github.omcoskun.converttools.coordinates.format.DmsFormat;
import io.github.omcoskun.converttools.coordinates.format.NmeaFormat;
import io.github.omcoskun.converttools.coordinates.model.CoordinateSource;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Random;

/**
 * NMEA 0183 position fields. Reads contracts/test-vectors/nmea.csv (the
 * mirror of packages/core-js/test/nmea.test.mjs), checks the accepted text
 * forms, the contract refusals and the half-last-digit round-trip property.
 */
public final class NmeaContractTest {
    private static final double TOLERANCE = 1e-12;

    private NmeaContractTest() {
    }

    public static void main(String[] args) throws IOException {
        Path directory = args.length == 1
                ? Path.of(args[0])
                : Path.of("contracts", "test-vectors");
        testVectors(directory.resolve("nmea.csv"));
        testTextForms();
        testRefusals();
        testFacade();
        testFormatMatchesDdm();
        testRoundTrip();
        System.out.println("Java NMEA contract tests passed.");
    }

    private static void testVectors(Path file) throws IOException {
        List<String> lines = Files.readAllLines(file, StandardCharsets.UTF_8);
        if (!lines.get(0).equals("id,kind,axis,digits,value,expected")) {
            throw new AssertionError("nmea.csv header changed: " + lines.get(0));
        }
        int formats = 0;
        int parses = 0;
        for (String line : lines.subList(1, lines.size())) {
            if (line.isBlank()) {
                continue;
            }
            String[] cells = line.split(",", -1);
            if (cells.length != 6) {
                throw new AssertionError("nmea.csv bad row: " + line);
            }
            String id = cells[0];
            CoordinateAxis axis = cells[2].equals("longitude")
                    ? CoordinateAxis.LONGITUDE
                    : CoordinateAxis.LATITUDE;
            int digits = Integer.parseInt(cells[3]);
            if (cells[1].equals("format")) {
                formats++;
                String actual = NmeaFormat.formatNmea(
                        Double.parseDouble(cells[4]),
                        axis,
                        digits
                );
                if (!actual.equals(cells[5])) {
                    throw new AssertionError(id + ": " + cells[4] + " gives "
                            + actual + ", GeographicLib " + cells[5]);
                }
            } else if (cells[1].equals("parse")) {
                parses++;
                double actual = NmeaFormat.parse(cells[4], axis);
                double expected = Double.parseDouble(cells[5]);
                // Double.parseDouble("-0") keeps the sign; so must parse().
                if (cells[5].equals("-0")
                        && Double.doubleToRawLongBits(actual)
                        != Double.doubleToRawLongBits(-0.0)) {
                    throw new AssertionError(id + ": " + cells[4]
                            + " lost the sign of -0");
                }
                if (!(Math.abs(actual - expected) <= TOLERANCE)) {
                    throw new AssertionError(id + ": " + cells[4] + " gives "
                            + actual + ", expected " + cells[5]);
                }
            } else {
                throw new AssertionError(id + ": unknown kind " + cells[1]);
            }
        }
        if (formats < 2500 || parses < 2500) {
            throw new AssertionError("nmea.csv has " + formats + " format and "
                    + parses + " parse rows");
        }
    }

    private static void testTextForms() {
        expectClose(parse("3956.0019,N", CoordinateAxis.LATITUDE),
                parse("3956.0019N", CoordinateAxis.LATITUDE), "comma form");
        expectClose(parse(" 3956.0019 N ", CoordinateAxis.LATITUDE),
                parse("3956.0019N", CoordinateAxis.LATITUDE), "spaces");
        expectClose(parse("3956.0N", CoordinateAxis.LATITUDE),
                39 + 56 / 60.0, "no fraction");
        expectClose(parse("0000.0000,n", CoordinateAxis.LATITUDE),
                0, "lowercase");
        expectClose(parse("9000N", CoordinateAxis.LATITUDE), 90, "pole");
        expectClose(parse("18000E", CoordinateAxis.LONGITUDE), 180,
                "antimeridian");
    }

    private static void testRefusals() {
        expectCode("INVALID_ANGLE", "",
                CoordinateAxis.LATITUDE);
        expectCode("INVALID_ANGLE", "3956.0019",
                CoordinateAxis.LATITUDE);
        expectCode("INVALID_ANGLE", "3956.0019E",
                CoordinateAxis.LATITUDE);
        expectCode("INVALID_ANGLE", "03251.5845N",
                CoordinateAxis.LONGITUDE);
        expectCode("INVALID_ANGLE", "+3956.0019N",
                CoordinateAxis.LATITUDE);
        expectCode("INVALID_ANGLE", "-3956.0019N",
                CoordinateAxis.LATITUDE);
        expectCode("INVALID_ANGLE", "956.0019N",
                CoordinateAxis.LATITUDE);
        expectCode("INVALID_ANGLE", "03956.0019N",
                CoordinateAxis.LATITUDE);
        expectCode("INVALID_ANGLE", "3956.N",
                CoordinateAxis.LATITUDE);
        expectCode("INVALID_ANGLE", "3960.0000N",
                CoordinateAxis.LATITUDE);
        expectCode("INVALID_ANGLE", "3956.0019,",
                CoordinateAxis.LATITUDE);
        expectCode("INVALID_ANGLE", "3956.0019,N,",
                CoordinateAxis.LATITUDE);
        expectCode("LATITUDE_OUT_OF_RANGE", "9100.0000N",
                CoordinateAxis.LATITUDE);
        expectCode("LATITUDE_OUT_OF_RANGE", "9000.0001N",
                CoordinateAxis.LATITUDE);
        expectCode("INVALID_ANGLE", "3251.5845E",
                CoordinateAxis.LONGITUDE);
        expectCode("LONGITUDE_OUT_OF_RANGE", "18100.0000E",
                CoordinateAxis.LONGITUDE);
    }

    private static void testFacade() {
        CoordinateSource source = Coordinates.fromNmea(
                "3956.0019N",
                "03251.5845E"
        );
        expectClose(source.point().latitude(), 39.933365, "facade latitude");
        expectClose(source.point().longitude(), 32.859741666666665,
                "facade longitude");
        CoordinateSource zero = Coordinates.fromNmea("0000S", "00000W");
        if (Double.doubleToRawLongBits(zero.point().latitude())
                != Double.doubleToRawLongBits(-0.0)
                || Double.doubleToRawLongBits(zero.point().longitude())
                != Double.doubleToRawLongBits(-0.0)) {
            throw new AssertionError("facade lost the sign of a S/W zero");
        }
        if (!NmeaFormat.formatNmea(zero.point().latitude(),
                CoordinateAxis.LATITUDE, 4).equals("0000.0000S")
                || !NmeaFormat.formatNmea(zero.point().longitude(),
                CoordinateAxis.LONGITUDE, 4).equals("00000.0000W")) {
            throw new AssertionError("facade zero formats with the wrong hemisphere");
        }
        try {
            Coordinates.fromNmea("3956.0019N", "18100.0000E");
            throw new AssertionError("facade accepted an out-of-range longitude");
        } catch (ConvertToolsException error) {
            if (error.code() != ErrorCode.LONGITUDE_OUT_OF_RANGE) {
                throw new AssertionError("facade: " + error.code()
                        + " != LONGITUDE_OUT_OF_RANGE");
            }
        }
    }

    private static void testFormatMatchesDdm() {
        double[][] values = {
                {39.933365, 0},
                {32.859742, 1},
                {-89.999999999999, 0},
                {179.999999999999, 1},
        };
        for (double[] value : values) {
            CoordinateAxis axis = value[1] == 0
                    ? CoordinateAxis.LATITUDE
                    : CoordinateAxis.LONGITUDE;
            for (int digits = 0; digits <= 9; digits++) {
                String nmea = NmeaFormat.formatNmea(value[0], axis, digits);
                String ddm = DmsFormat.formatDdm(value[0], axis, digits)
                        .replace("°", "")
                        .replace("'", "");
                if (!nmea.equals(ddm)) {
                    throw new AssertionError(value[0] + " " + axis + " p"
                            + digits + ": " + nmea + " != " + ddm);
                }
            }
        }
    }

    private static void testRoundTrip() {
        Random random = new Random(0x5eedc0deL);
        for (int index = 0; index < 10000; index++) {
            double latitude = -90 + 180 * random.nextDouble();
            double longitude = -180 + 360 * random.nextDouble();
            for (int digits = 0; digits <= 9; digits++) {
                checkRoundTrip(latitude, CoordinateAxis.LATITUDE, digits);
                checkRoundTrip(longitude, CoordinateAxis.LONGITUDE, digits);
            }
        }
    }

    private static void checkRoundTrip(
            double value,
            CoordinateAxis axis,
            int digits
    ) {
        double roundTrip = NmeaFormat.parse(
                NmeaFormat.formatNmea(value, axis, digits),
                axis
        );
        double limit = 0.5 * Math.pow(10, -digits) / 60 + TOLERANCE;
        if (!(Math.abs(roundTrip - value) <= limit)) {
            throw new AssertionError(axis + " " + value + " p" + digits
                    + ": " + roundTrip + " off by "
                    + Math.abs(roundTrip - value) + " > " + limit);
        }
    }

    private static double parse(String text, CoordinateAxis axis) {
        return NmeaFormat.parse(text, axis);
    }

    private static void expectClose(
            double actual,
            double expected,
            String label
    ) {
        if (!(Math.abs(actual - expected) <= TOLERANCE)) {
            throw new AssertionError(label + ": " + actual + " != " + expected);
        }
    }

    private static void expectCode(
            String code,
            String text,
            CoordinateAxis axis
    ) {
        try {
            NmeaFormat.parse(text, axis);
            throw new AssertionError("no error for " + text);
        } catch (ConvertToolsException error) {
            if (!error.code().name().equals(code)) {
                throw new AssertionError(text + ": " + error.code()
                        + " != " + code);
            }
        }
    }
}
