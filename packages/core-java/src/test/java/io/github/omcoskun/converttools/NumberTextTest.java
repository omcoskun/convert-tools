package io.github.omcoskun.converttools;

import io.github.omcoskun.converttools.coordinates.core.CoordinateMath;
import io.github.omcoskun.converttools.coordinates.format.CoordinateAxis;
import io.github.omcoskun.converttools.coordinates.format.DmsFormat;
import io.github.omcoskun.converttools.coordinates.format.NmeaFormat;
import io.github.omcoskun.converttools.coordinates.grid.Gars;
import io.github.omcoskun.converttools.coordinates.grid.Georef;
import io.github.omcoskun.converttools.coordinates.grid.Mgrs;
import io.github.omcoskun.converttools.coordinates.model.GridCoordinate;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Locale;
import java.util.Random;

/**
 * The library writes numbers with its own arithmetic (DecimalText). Here the
 * same texts are made with BigDecimal, which is exact, and String.format, in
 * locales with other digits and letter case rules too.
 */
public final class NumberTextTest {
    private static final int VALUES = 20_000;

    private NumberTextTest() {
    }

    public static void main(String[] args) {
        Locale before = Locale.getDefault();
        try {
            for (String tag : List.of("en-US", "tr-TR", "ar-EG-u-nu-arab", "hi-IN-u-nu-deva",
                    "th-TH-u-nu-thai")) {
                Locale.setDefault(Locale.forLanguageTag(tag));
                Random random = new Random(17);
                for (int index = 0; index < VALUES; index++) {
                    checkFixed(anyNumber(random), random.nextInt(16));
                    double tie = tie(random);
                    int digits = random.nextInt(16);
                    checkFixed(tie, digits);
                    checkFixed(Math.nextUp(tie), digits);
                    checkFixed(Math.nextDown(tie), digits);
                    checkAngles(random, random.nextInt(10));
                    checkGrids(random);
                }
            }
        } finally {
            Locale.setDefault(before);
        }
        for (int digits = 0; digits < 16; digits++) {
            for (double value : new double[]{0, Double.MIN_VALUE, 0.5 * Math.pow(10, -digits),
                    Math.nextDown(0.5 * Math.pow(10, -digits)), Math.pow(10, -digits), 0x1p51 + 0.5,
                    0x1p52 - 0.5, 0x1p52, 0x1p53, 1e22, Double.MAX_VALUE}) {
                checkFixed(value, digits);
                checkFixed(-value, digits);
            }
        }
        equal("0", CoordinateMath.fixed(-0.0, 0));
        equal("0.000", CoordinateMath.fixed(-0.0004, 3));
        equal("-0.001", CoordinateMath.fixed(-0.0006, 3));
        equal("763779.860", CoordinateMath.fixed(763779.8605, 3));
        System.out.println("Java number text tests passed.");
    }

    /** Any size and sign, with small and usual ones more often. */
    private static double anyNumber(Random random) {
        return switch (random.nextInt(4)) {
            case 0 -> Double.longBitsToDouble(random.nextLong());
            case 1 -> random.nextDouble() * 360 - 180;
            case 2 -> (random.nextDouble() - 0.5) * Math.pow(10, random.nextInt(34) - 17);
            default -> random.nextInt(2_000_000) / 1000.0 - 1000;
        };
    }

    /** An odd multiple of a power of two, which lies exactly between two texts. */
    private static double tie(Random random) {
        return Math.scalb(2.0 * random.nextInt(1 << 20) - (1 << 20) + 1, -1 - random.nextInt(17));
    }

    private static void checkFixed(double value, int digits) {
        if (!Double.isFinite(value)) {
            return;
        }
        double kept = Math.abs(value) < 0.5 * Math.pow(10, -digits) ? 0 : value;
        equal(new BigDecimal(kept).setScale(digits, RoundingMode.HALF_UP).toPlainString(),
                CoordinateMath.fixed(value, digits));
    }

    private static void checkAngles(Random random, int digits) {
        boolean northSouth = random.nextBoolean();
        CoordinateAxis axis = northSouth ? CoordinateAxis.LATITUDE : CoordinateAxis.LONGITUDE;
        double limit = northSouth ? 90 : 180;
        double value = switch (random.nextInt(4)) {
            case 0 -> (random.nextInt(2 * 3600 * (int) limit + 1) - 3600 * limit) / 3600;
            case 1 -> Math.scalb(random.nextInt(1 << 20) * limit, -20);
            case 2 -> Math.copySign(random.nextInt((int) limit + 1) * Math.nextDown(1.0), random.nextGaussian());
            default -> random.nextDouble() * 2 * limit - limit;
        };
        String letter = northSouth ? value < 0 || 1 / value < 0 ? "S" : "N"
                : value < 0 || 1 / value < 0 ? "W" : "E";
        String width = northSouth ? "%02d" : "%03d";
        String[] seconds = parts(value, 3600, digits);
        int second = Integer.parseInt(seconds[1]);
        equal(String.format(Locale.ROOT, width + "°%02d'%02d%s\"%s", Integer.valueOf(seconds[0]),
                second / 60, second % 60, seconds[2], letter), DmsFormat.formatDms(value, axis, digits));
        String[] minutes = parts(value, 60, digits);
        int minute = Integer.parseInt(minutes[1]);
        equal(String.format(Locale.ROOT, width + "°%02d%s'%s", Integer.valueOf(minutes[0]), minute,
                minutes[2], letter), DmsFormat.formatDdm(value, axis, digits));
        equal(String.format(Locale.ROOT, width + "%02d%s%s", Integer.valueOf(minutes[0]), minute,
                minutes[2], letter), NmeaFormat.formatNmea(value, axis, digits));
    }

    /** Whole degrees, whole units below a degree and ".123", a tie to even. */
    private static String[] parts(double value, int perDegree, int digits) {
        double whole = Math.floor(Math.abs(value));
        BigDecimal rest = new BigDecimal((Math.abs(value) - whole) * perDegree)
                .setScale(digits, RoundingMode.HALF_EVEN);
        int units = rest.intValue();
        String text = rest.toPlainString();
        return new String[]{
                Integer.toString((int) whole + units / perDegree),
                Integer.toString(units % perDegree),
                digits == 0 ? "" : text.substring(text.indexOf('.'))
        };
    }

    private static void checkGrids(Random random) {
        int precision = random.nextInt(6);
        int zone = 1 + random.nextInt(60);
        int easting = 200_000 + random.nextInt(600_000);
        int northing = 1_000_000 + random.nextInt(6_000_000);
        String code = Mgrs.encode(new GridCoordinate(zone, true, easting, northing), precision);
        equal(String.format(Locale.ROOT, "%02d", zone), code.substring(0, 2));
        equal(String.format(Locale.ROOT, "%05d", easting % 100_000).substring(0, precision)
                + String.format(Locale.ROOT, "%05d", northing % 100_000).substring(0, precision), code.substring(5));

        // The south-west corner of a cell plus a quarter of its size.
        int column = random.nextInt(720);
        equal(String.format(Locale.ROOT, "%03d", column + 1),
                Gars.encode(column / 2.0 - 180 + 1.0 / 48, random.nextInt(90)).substring(0, 3));
        int minute = random.nextInt(60);
        int minute2 = random.nextInt(60);
        equal(String.format(Locale.ROOT, "%02d%02d", minute, minute2), Georef.encode(
                random.nextInt(180) + (minute + 0.25) / 60, random.nextInt(90) + (minute2 + 0.25) / 60, 2)
                .substring(4));
    }

    private static void equal(String expected, String actual) {
        if (!actual.equals(expected)) {
            throw new AssertionError("Expected " + expected + " but got " + actual + " in "
                    + Locale.getDefault());
        }
    }
}
