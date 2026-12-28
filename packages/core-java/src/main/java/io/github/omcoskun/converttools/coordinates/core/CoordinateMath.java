package io.github.omcoskun.converttools.coordinates.core;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import io.github.omcoskun.converttools.TextInput;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.regex.Pattern;

public final class CoordinateMath {
    public static final double DEGREE = Math.PI / 180;
    public static final double RADIAN = 180 / Math.PI;

    private static final Pattern DECIMAL = Pattern.compile(
            "^[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?$",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern COMMA_GROUPS = Pattern.compile(
            "[+-]?[1-9]\\d{0,2}(?:,\\d{3})+"
    );

    // Half a unit of the last digit, by the number of fraction digits.
    private static final double[] ROUNDS_TO_ZERO = roundsToZero();

    private CoordinateMath() {
    }

    public static double parseNumber(String value, String name) {
        String source = TextInput.strip(value).replace(',', '.');
        if (!DECIMAL.matcher(source).matches()) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER,
                    name + " is not a valid number."
            );
        }
        double result = Double.parseDouble(source);
        if (!Double.isFinite(result)) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER, name + " is not finite.");
        }
        return result;
    }

    /**
     * {@link #parseNumber} for metres. "500,000" is refused: it is five
     * hundred metres with a decimal comma and five hundred kilometres with a
     * thousands comma, and nothing in the text tells which.
     */
    public static double parseMetres(String value, String name) {
        if (COMMA_GROUPS.matcher(TextInput.strip(value)).matches()) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER,
                    name + " is ambiguous: the comma can be a decimal or a "
                            + "thousands separator. Write it without the "
                            + "comma, or with a decimal point."
            );
        }
        return parseNumber(value, name);
    }

    public static CoordinatePoint point(double latitude, double longitude) {
        return new CoordinatePoint(latitude, longitude);
    }

    public static double normalizeLongitude(double longitude) {
        if (longitude >= -180 && longitude <= 180) {
            return longitude;
        }

        double normalized = ((longitude + 180) % 360 + 360) % 360 - 180;
        return normalized == -180 && longitude > 0 ? 180 : normalized;
    }

    /**
     * The binary value rounded exactly to {@code digits} decimals, a tie away
     * from zero, as JavaScript's toFixed does. String.format would round the
     * shortest decimal text of the value instead.
     */
    public static String fixed(double value, int digits) {
        if (digits < 0 || digits > 15) {
            throw new ConvertToolsException(ErrorCode.INVALID_PRECISION,
                    "Fraction digits must be between 0 and 15."
            );
        }
        double magnitude = Math.abs(value);
        if (magnitude < ROUNDS_TO_ZERO[digits]) {
            magnitude = 0;
        }
        if (!DecimalText.canScale(magnitude, digits)) {
            return new BigDecimal(value)
                    .setScale(digits, RoundingMode.HALF_UP)
                    .toPlainString();
        }
        long scaled = DecimalText.scaled(magnitude, digits, false);
        StringBuilder text = new StringBuilder();
        if (value < 0 && scaled != 0) {
            text.append('-');
        }
        return DecimalText.appendScaled(text, scaled, digits).toString();
    }

    private static double[] roundsToZero() {
        double[] result = new double[16];
        for (int digits = 0; digits < result.length; digits++) {
            result[digits] = 0.5 * Math.pow(10, -digits);
        }
        return result;
    }

    public static String compactNumber(double value, int digits) {
        String result = fixed(value, digits);
        if (result.indexOf('.') < 0) {
            return result;
        }
        int end = result.length();
        while (result.charAt(end - 1) == '0') {
            end--;
        }
        if (result.charAt(end - 1) == '.') {
            end--;
        }
        return result.substring(0, end);
    }
}
