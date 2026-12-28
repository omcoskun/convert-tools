package io.github.omcoskun.converttools.coordinates.core;

/**
 * Digits of rounded numbers, for use inside the library: the text that
 * {@code BigDecimal.setScale} and {@code String.format} give, about ten times
 * as fast. Every digit is ASCII in every locale.
 */
public final class DecimalText {
    private static final long[] POWERS_OF_TEN = powersOfTen();
    // Below this a double still has a bit for one half.
    private static final double MAXIMUM_SCALED = 1L << 52;

    private DecimalText() {
    }

    private static long[] powersOfTen() {
        long[] result = new long[16];
        result[0] = 1;
        for (int digits = 1; digits < result.length; digits++) {
            result[digits] = result[digits - 1] * 10;
        }
        return result;
    }

    /** 10^digits for 0 to 15 digits. */
    public static long powerOfTen(int digits) {
        return POWERS_OF_TEN[digits];
    }

    /** True when {@link #scaled} takes the number; false for NaN too. */
    static boolean canScale(double magnitude, int digits) {
        return magnitude * POWERS_OF_TEN[digits] < MAXIMUM_SCALED;
    }

    /**
     * magnitude · 10^digits as a whole number, rounded exactly from the binary
     * value.
     *
     * @param magnitude not negative, and below 2^52 / 10^digits, which is not
     *                  checked here
     * @param digits    0 to 15
     * @param tieToEven what an exact tie does: to the even number, or up
     */
    public static long scaled(double magnitude, int digits, boolean tieToEven) {
        double power = POWERS_OF_TEN[digits];
        double product = magnitude * power;
        // The product is rounded; product + error is the exact one.
        double error = Math.fma(magnitude, power, -product);
        long whole = (long) product;
        // Its sign is right: the subtractions are exact where they come near 0.
        double beyondHalf = product - whole - 0.5 + error;
        boolean up = beyondHalf > 0
                || beyondHalf == 0 && !(tieToEven && whole % 2 == 0);
        return up ? whole + 1 : whole;
    }

    /** Appends value / 10^digits with all its decimals, "0.050" for 50 and 3. */
    static StringBuilder appendScaled(StringBuilder text, long value, int digits) {
        long power = POWERS_OF_TEN[digits];
        text.append(value / power);
        return appendFraction(text, value % power, digits);
    }

    /** Appends a decimal point and the digits after it, or nothing for 0 digits. */
    public static StringBuilder appendFraction(StringBuilder text, long value, int digits) {
        return digits == 0 ? text : appendPadded(text.append('.'), value, digits);
    }

    /** Appends a number that is not negative, with zeros in front up to the width. */
    public static StringBuilder appendPadded(StringBuilder text, long value, int width) {
        for (int digit = width - 1; digit > 0 && value < POWERS_OF_TEN[digit]; digit--) {
            text.append('0');
        }
        return text.append(value);
    }
}
