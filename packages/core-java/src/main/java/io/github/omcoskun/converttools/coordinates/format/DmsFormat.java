package io.github.omcoskun.converttools.coordinates.format;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import io.github.omcoskun.converttools.TextInput;
import io.github.omcoskun.converttools.coordinates.core.DecimalText;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;

import java.util.Locale;
import java.util.Objects;

import static io.github.omcoskun.converttools.coordinates.core.DecimalText.appendFraction;
import static io.github.omcoskun.converttools.coordinates.core.DecimalText.appendPadded;

public final class DmsFormat {
    private static final int DEGREES = 0;
    private static final int MINUTES = 1;
    private static final int SECONDS = 2;
    // The marks GeographicLib knows, with those that word processors insert.
    private static final String DEGREE_MARKS = "°º⁰˚∘*dD";
    private static final String MINUTE_MARKS = "'′‵´‘’‛ʹˊˋ`mM";
    private static final String SECOND_MARKS = "\"″‶˝“”‟ʺ";
    // Two of these in a row are a seconds mark.
    private static final String PRIMES = "'′‵´‘’‛ʹˊˋ`";
    // Hyphen, minus sign, dashes.
    private static final String MINUS_SIGNS = "-−‐‑–—";
    private static final String HEMISPHERES = "NSEWnsew";

    private DmsFormat() {
    }

    /**
     * Parses degree-minute-second text such as {@code 39°56'00.114"N}. A unit
     * mark decides what its number is: {@code 39°30"} is 39 degrees 30 seconds
     * and {@code 39'} is 39 minutes. Numbers without marks are degrees,
     * minutes, seconds in that order. A sign and a hemisphere letter together
     * are refused, except a plus with N or E.
     */
    public static double parse(String value, CoordinateAxis axis) {
        Objects.requireNonNull(value, "value");
        Objects.requireNonNull(axis, "axis");
        String text = TextInput.strip(value).replace(',', '.');
        if (text.isEmpty()) {
            throw invalidAngle("Angle is empty.");
        }

        char hemisphere = 0;
        boolean trailing = false;
        if (HEMISPHERES.indexOf(text.charAt(0)) >= 0) {
            hemisphere = TextInput.upperAscii(text.charAt(0));
            text = TextInput.strip(text.substring(1));
        } else if (HEMISPHERES.indexOf(text.charAt(text.length() - 1)) >= 0) {
            hemisphere = TextInput.upperAscii(text.charAt(text.length() - 1));
            trailing = true;
            text = TextInput.strip(text.substring(0, text.length() - 1));
        }
        for (int index = 0; index < text.length(); index++) {
            if (HEMISPHERES.indexOf(text.charAt(index)) >= 0) {
                throw invalidAngle(hemisphere != 0
                        ? "Angle has multiple hemispheres."
                        : "The hemisphere letter must be at the start or at the end.");
            }
        }
        if (hemisphere != 0
                && (axis == CoordinateAxis.LATITUDE ? "NS" : "EW")
                        .indexOf(hemisphere) < 0) {
            throw invalidAngle("Hemisphere does not match the coordinate axis.");
        }

        char explicitSign = 0;
        if (!text.isEmpty()) {
            char first = text.charAt(0);
            explicitSign = first == '+' ? '+' : MINUS_SIGNS.indexOf(first) >= 0 ? '-' : 0;
            if (explicitSign != 0) {
                text = text.substring(1);
            }
        }
        if (text.isEmpty()) {
            throw invalidAngle("Angle must contain degrees, minutes or seconds.");
        }
        Components components = readComponents(text);
        if (components.ambiguousSeconds() && trailing && hemisphere == 'S') {
            throw invalidAngle(
                    "A trailing S after minutes written with m is ambiguous. "
                            + "Use a seconds quote before S for south.");
        }

        boolean southOrWest = hemisphere == 'S' || hemisphere == 'W';
        if (hemisphere != 0
                && (explicitSign == '-' || (explicitSign == '+' && southOrWest))) {
            // -39S is -39 when the letter only repeats the sign, and +39 for
            // GeographicLib, which multiplies the two.
            throw invalidAngle("Use either a sign or a hemisphere letter, not both.");
        }

        double degrees = componentValue(components.parts()[DEGREES], "Degrees", false);
        double minutes = componentValue(components.parts()[MINUTES], "Minutes", true);
        double seconds = componentValue(components.parts()[SECONDS], "Seconds", true);
        int sign = southOrWest || explicitSign == '-' ? -1 : 1;
        double result = sign * (degrees + minutes / 60 + seconds / 3600);
        double maximum = axis == CoordinateAxis.LATITUDE ? 90 : 180;
        if (Math.abs(result) > maximum) {
            throw new ConvertToolsException(
                    axis == CoordinateAxis.LATITUDE
                            ? ErrorCode.LATITUDE_OUT_OF_RANGE
                            : ErrorCode.LONGITUDE_OUT_OF_RANGE,
                    axis.name().toLowerCase(Locale.ROOT)
                            + " is outside its valid range."
            );
        }
        return result;
    }

    /**
     * Number text of the degrees, minutes and seconds ("" where absent), and
     * whether the last number has no mark, stands for seconds and follows
     * minutes written with the letter m.
     */
    private record Components(String[] parts, boolean ambiguousSeconds) {
    }

    /**
     * Reads the numbers of an angle without sign and hemisphere. A number
     * without a mark, or followed by a colon, is the next smaller unit. Units
     * run from degrees to seconds, each at most once. Same rules as
     * GeographicLib's DMS::Decode, plus white space and the letter m.
     */
    private static Components readComponents(String text) {
        String[] parts = {"", "", ""};
        int next = DEGREES;
        int position = 0;
        boolean minuteLetter = false;
        boolean lastIsUnmarked = false;
        boolean afterColon = false;
        while (position < text.length()) {
            if (next > DEGREES && parts[next - 1].indexOf('.') >= 0) {
                throw invalidAngle("A decimal point is allowed only in the last component.");
            }
            boolean bareFraction =
                    next > DEGREES && !afterColon && text.charAt(position) == '.';
            int end = numberEnd(text, position);
            if (end == position) {
                throw invalidAngle("Angle must be numbers, each with at most one unit mark.");
            }
            String number = text.substring(position, end);
            position = skipSpace(text, end);

            char mark = position < text.length() ? text.charAt(position) : 0;
            boolean colon = false;
            boolean marked = true;
            int unit = next;
            if (mark == 0) {
                marked = false;
            } else if (DEGREE_MARKS.indexOf(mark) >= 0) {
                unit = DEGREES;
                position++;
            } else if (SECOND_MARKS.indexOf(mark) >= 0) {
                unit = SECONDS;
                position++;
            } else if (PRIMES.indexOf(mark) >= 0
                    && position + 1 < text.length()
                    && PRIMES.indexOf(text.charAt(position + 1)) >= 0) {
                unit = SECONDS;
                position += 2;
            } else if (MINUTE_MARKS.indexOf(mark) >= 0) {
                unit = MINUTES;
                position++;
                minuteLetter = mark == 'm' || mark == 'M';
            } else if (mark == ':') {
                colon = true;
                position++;
            } else {
                marked = false; // another number after white space, or an error above
            }
            if (bareFraction && (lastIsUnmarked || !marked)) {
                // 39°.5 and 39 .5 are 39.5 degrees or 39 degrees and half a minute.
                throw invalidAngle("A number that starts with a point needs its own unit mark.");
            }
            afterColon = colon;
            position = skipSpace(text, position);
            if (colon && position == text.length()) {
                throw invalidAngle("A colon must be followed by a number.");
            }
            if (unit < next || unit > SECONDS) {
                throw invalidAngle("Components must run from degrees to seconds, each at most once.");
            }
            parts[unit] = number;
            next = unit + 1;
            lastIsUnmarked = !marked;
        }
        return new Components(parts, lastIsUnmarked && minuteLetter && next > SECONDS);
    }

    /** End of the unsigned decimal number at start, or start when there is none. */
    private static int numberEnd(String text, int start) {
        int position = skipDigits(text, start);
        int digits = position - start;
        if (position < text.length() && text.charAt(position) == '.') {
            int afterPoint = skipDigits(text, position + 1);
            digits += afterPoint - position - 1;
            position = afterPoint;
        }
        return digits > 0 ? position : start;
    }

    private static int skipDigits(String text, int start) {
        int position = start;
        while (position < text.length() && TextInput.isDigit(text.charAt(position))) {
            position++;
        }
        return position;
    }

    private static int skipSpace(String text, int start) {
        int position = start;
        while (position < text.length() && TextInput.isSpace(text.charAt(position))) {
            position++;
        }
        return position;
    }

    private static double componentValue(String text, String name, boolean below60) {
        if (text.isEmpty()) {
            return 0;
        }
        double value = Double.parseDouble(text);
        if (!Double.isFinite(value)) {
            throw invalidAngle("Angle contains an invalid number.");
        }
        if (below60 && (text.indexOf('.') >= 0 ? value > 60 : value >= 60)) {
            throw invalidAngle(name + " must be below 60, or at most 60 when written "
                    + "with a decimal point.");
        }
        return value;
    }

    private static ConvertToolsException invalidAngle(String message) {
        return new ConvertToolsException(ErrorCode.INVALID_ANGLE, message);
    }

    public static CoordinatePoint parsePair(
            String latitude,
            String longitude
    ) {
        return new CoordinatePoint(
                parse(latitude, CoordinateAxis.LATITUDE),
                parse(longitude, CoordinateAxis.LONGITUDE)
        );
    }

    public static String formatDms(double value, CoordinateAxis axis) {
        return formatDms(value, axis, 5);
    }

    public static String formatDms(
            double value,
            CoordinateAxis axis,
            int secondDigits
    ) {
        validateValue(value, axis);
        validateDigits(secondDigits);
        Parts parts = encodeParts(value, 3600, secondDigits);
        int degreeWidth = axis == CoordinateAxis.LONGITUDE ? 3 : 2;
        StringBuilder text = new StringBuilder(24);
        appendPadded(text, parts.degrees(), degreeWidth).append('°');
        appendPadded(text, parts.units() / 60, 2).append('\'');
        appendPadded(text, parts.units() % 60, 2);
        return appendFraction(text, parts.fraction(), secondDigits)
                .append('"')
                .append(hemisphere(value, axis))
                .toString();
    }

    public static String formatDdm(double value, CoordinateAxis axis) {
        return formatDdm(value, axis, 7);
    }

    public static String formatDdm(
            double value,
            CoordinateAxis axis,
            int minuteDigits
    ) {
        validateValue(value, axis);
        validateDigits(minuteDigits);
        Parts parts = encodeParts(value, 60, minuteDigits);
        int degreeWidth = axis == CoordinateAxis.LONGITUDE ? 3 : 2;
        StringBuilder text = new StringBuilder(24);
        appendPadded(text, parts.degrees(), degreeWidth).append('°');
        appendPadded(text, parts.units(), 2);
        return appendFraction(text, parts.fraction(), minuteDigits)
                .append('\'')
                .append(hemisphere(value, axis))
                .toString();
    }

    static void validateValue(double value, CoordinateAxis axis) {
        Objects.requireNonNull(axis, "axis");
        double maximum = axis == CoordinateAxis.LATITUDE ? 90 : 180;
        if (!Double.isFinite(value) || Math.abs(value) > maximum) {
            throw new ConvertToolsException(
                    axis == CoordinateAxis.LATITUDE
                            ? ErrorCode.LATITUDE_OUT_OF_RANGE
                            : ErrorCode.LONGITUDE_OUT_OF_RANGE,
                    "Angle is outside its valid range."
            );
        }
    }

    static void validateDigits(int digits) {
        if (digits < 0 || digits > 9) {
            throw new ConvertToolsException(ErrorCode.INVALID_PRECISION,
                    "Angle precision must be between 0 and 9."
            );
        }
    }

    static String hemisphere(double value, CoordinateAxis axis) {
        boolean negative = Double.doubleToRawLongBits(value) < 0;
        if (axis == CoordinateAxis.LATITUDE) {
            return negative ? "S" : "N";
        }
        return negative ? "W" : "E";
    }

    /**
     * Whole degrees, whole minutes or seconds below a degree (already carried)
     * and the digits after the decimal point as a number (11400 for ".11400").
     */
    record Parts(long degrees, int units, long fraction) {
    }

    /**
     * As GeographicLib DMS::Encode: the whole degrees are split off first
     * (exactly), the rest is turned into minutes or seconds with one rounding
     * and written with {@code digits} decimals, rounded exactly from the
     * binary value with an exact tie to even (as printf); a carry to 60 goes
     * into the next component. perDegree is 60 (minutes) or 3600 (seconds).
     */
    static Parts encodeParts(double value, int perDegree, int digits) {
        double magnitude = Math.abs(value);
        double whole = Math.floor(magnitude);
        long scaled = DecimalText.scaled((magnitude - whole) * perDegree, digits, true);
        long unit = DecimalText.powerOfTen(digits);
        int units = (int) (scaled / unit);
        return new Parts(
                (long) whole + units / perDegree,
                units % perDegree,
                scaled % unit
        );
    }
}
