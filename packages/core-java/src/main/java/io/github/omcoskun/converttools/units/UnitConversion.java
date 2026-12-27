package io.github.omcoskun.converttools.units;

/**
 * An exact conversion and its decimal text. {@code exactMetres} is null when
 * the category is not length.
 */
public record UnitConversion(
        Rational exactValue,
        Rational exactMetres,
        String value,
        boolean exactDecimal,
        boolean rounded,
        boolean terminatingDecimal,
        Integer requiredFractionDigits,
        int precision,
        String roundingMode,
        Rational exactFactor,
        String factor,
        UnitDefinition from,
        UnitDefinition to
) {
}
