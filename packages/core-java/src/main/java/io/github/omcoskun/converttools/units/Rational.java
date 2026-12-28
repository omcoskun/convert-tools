package io.github.omcoskun.converttools.units;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import io.github.omcoskun.converttools.TextInput;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.math.RoundingMode;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public record Rational(BigInteger numerator, BigInteger denominator) {
    private static final int MAX_DECIMAL_EXPONENT = 1000;
    private static final int MAX_INPUT_DIGITS = 4096;
    private static final int MAX_RATIONAL_DIGITS = 8192;
    private static final BigInteger FIRST_TOO_LONG =
            BigInteger.TEN.pow(MAX_RATIONAL_DIGITS);
    private static final Pattern SPACE_GROUPS = Pattern.compile(
            "[+-]?(?:\\d{1,3}(?: \\d{3})+|\\d*)"
                    + "(?:[.,](?:\\d{3}(?: \\d{3})* \\d{1,3}|\\d*))?(?:[eE][+-]?\\d+)?"
    );
    private static final Pattern DECIMAL_PATTERN = Pattern.compile(
            "[+-]?(?:(?:\\d+(?:\\.\\d*)?)|(?:\\.\\d+))"
                    + "(?:[eE]([+-]?\\d+))?"
    );

    public Rational {
        Objects.requireNonNull(numerator, "numerator");
        Objects.requireNonNull(denominator, "denominator");
        requireDigitLimit(
                numerator,
                "Rational numerator"
        );
        requireDigitLimit(
                denominator,
                "Rational denominator"
        );
        if (denominator.signum() == 0) {
            throw new ConvertToolsException(ErrorCode.DIVISION_BY_ZERO, "Division by zero is not allowed.");
        }

        if (denominator.signum() < 0) {
            numerator = numerator.negate();
            denominator = denominator.negate();
        }

        if (numerator.signum() == 0) {
            denominator = BigInteger.ONE;
        } else {
            BigInteger divisor = numerator.gcd(denominator);
            numerator = numerator.divide(divisor);
            denominator = denominator.divide(divisor);
        }
    }

    public static Rational of(long numerator, long denominator) {
        return new Rational(
                BigInteger.valueOf(numerator),
                BigInteger.valueOf(denominator)
        );
    }

    /**
     * Parses an exact decimal such as "1852", "-0,25" or "3e-4". White space
     * inside the number is accepted only between groups of three digits
     * ("1 852 000"), so that "39 32" is not read as 3932.
     */
    public static Rational parse(String input) {
        String normalized = TextInput.strip(
                Objects.requireNonNull(input, "input")
        );
        StringBuilder spaced = new StringBuilder(normalized.length());
        for (int index = 0; index < normalized.length(); index++) {
            char c = normalized.charAt(index);
            spaced.append(TextInput.isSpace(c) ? ' ' : c);
        }
        boolean hasSpace = spaced.indexOf(" ") >= 0;
        if (hasSpace && !SPACE_GROUPS.matcher(spaced).matches()) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER,
                    "White space is accepted only between groups of three digits."
            );
        }
        normalized = spaced.toString().replace(" ", "").replace(',', '.');
        if (normalized.length() > MAX_INPUT_DIGITS + 16) {
            throw new ConvertToolsException(ErrorCode.INPUT_LIMIT_EXCEEDED,
                    "Decimal values must contain at most "
                            + MAX_INPUT_DIGITS
                            + " digits."
            );
        }
        Matcher matcher = DECIMAL_PATTERN.matcher(normalized);
        if (!matcher.matches()) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER, "Enter a valid decimal number.");
        }
        int exponentIndex = Math.max(
                normalized.indexOf('e'),
                normalized.indexOf('E')
        );
        String significand = exponentIndex < 0
                ? normalized
                : normalized.substring(0, exponentIndex);
        long digitCount = significand.chars()
                .filter(Character::isDigit)
                .count();
        if (digitCount > MAX_INPUT_DIGITS) {
            throw new ConvertToolsException(ErrorCode.INPUT_LIMIT_EXCEEDED,
                    "Decimal values must contain at most "
                            + MAX_INPUT_DIGITS
                            + " digits."
            );
        }
        String exponentText = matcher.group(1);
        if (exponentText != null) {
            final int exponent;
            try {
                exponent = Integer.parseInt(exponentText);
            } catch (NumberFormatException exception) {
                throw new ConvertToolsException(ErrorCode.INPUT_LIMIT_EXCEEDED,
                        "Exponent must be between -"
                                + MAX_DECIMAL_EXPONENT
                                + " and "
                                + MAX_DECIMAL_EXPONENT
                                + ".",
                        exception
                );
            }
            if (Math.abs((long) exponent) > MAX_DECIMAL_EXPONENT) {
                throw new ConvertToolsException(ErrorCode.INPUT_LIMIT_EXCEEDED,
                        "Exponent must be between -"
                                + MAX_DECIMAL_EXPONENT
                                + " and "
                                + MAX_DECIMAL_EXPONENT
                                + "."
                );
            }
        }

        BigDecimal decimal = new BigDecimal(normalized);
        BigInteger numerator = decimal.unscaledValue();
        int scale = decimal.scale();
        if (scale < 0) {
            return new Rational(
                    numerator.multiply(BigInteger.TEN.pow(-scale)),
                    BigInteger.ONE
            );
        }
        return new Rational(numerator, BigInteger.TEN.pow(scale));
    }

    private static void requireDigitLimit(
            BigInteger value,
            String label
    ) {
        // Compared, not written out: the text of a number of 12 MB takes 40
        // seconds.
        if (value.abs().compareTo(FIRST_TOO_LONG) >= 0) {
            throw new ConvertToolsException(ErrorCode.INPUT_LIMIT_EXCEEDED,
                    label + " must contain at most "
                            + MAX_RATIONAL_DIGITS + " digits."
            );
        }
    }

    public Rational add(Rational other) {
        return new Rational(
                numerator.multiply(other.denominator)
                        .add(other.numerator.multiply(denominator)),
                denominator.multiply(other.denominator)
        );
    }

    public Rational subtract(Rational other) {
        return new Rational(
                numerator.multiply(other.denominator)
                        .subtract(other.numerator.multiply(denominator)),
                denominator.multiply(other.denominator)
        );
    }

    public Rational multiply(Rational other) {
        return new Rational(
                numerator.multiply(other.numerator),
                denominator.multiply(other.denominator)
        );
    }

    public Rational divide(Rational other) {
        if (other.numerator.signum() == 0) {
            throw new ConvertToolsException(ErrorCode.DIVISION_BY_ZERO, "Division by zero is not allowed.");
        }
        return new Rational(
                numerator.multiply(other.denominator),
                denominator.multiply(other.numerator)
        );
    }

    public boolean hasTerminatingDecimal() {
        return exactFractionDigits() != null;
    }

    public Integer exactFractionDigits() {
        BigInteger five = BigInteger.valueOf(5);
        int twos = denominator.getLowestSetBit();
        BigInteger value = denominator.shiftRight(twos);
        int fives = 0;
        BigInteger[] parts = value.divideAndRemainder(five);
        while (parts[1].signum() == 0) {
            value = parts[0];
            parts = value.divideAndRemainder(five);
            fives++;
        }
        return value.equals(BigInteger.ONE) ? Math.max(twos, fives) : null;
    }

    public String format(int maximumFractionDigits) {
        if (maximumFractionDigits < 0 || maximumFractionDigits > 60) {
            throw new ConvertToolsException(ErrorCode.INVALID_PRECISION,
                    "maximumFractionDigits must be between 0 and 60."
            );
        }
        BigDecimal decimal = new BigDecimal(numerator).divide(
                new BigDecimal(denominator),
                maximumFractionDigits,
                RoundingMode.HALF_UP
        );
        String output = decimal.stripTrailingZeros().toPlainString();
        return output.equals("-0") ? "0" : output;
    }
}
