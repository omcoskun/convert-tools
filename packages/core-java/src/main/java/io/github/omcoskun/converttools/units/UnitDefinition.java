package io.github.omcoskun.converttools.units;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import java.util.Objects;

/**
 * A unit and its exact size.
 *
 * @param id            name used in the calls
 * @param symbol        text to show
 * @param metresPerUnit size in the base unit of the category: metres for a
 *                      length, degrees for an angle. The name is older than the
 *                      second category
 */
public record UnitDefinition(
        String id,
        String symbol,
        Rational metresPerUnit
) {
    public UnitDefinition {
        Objects.requireNonNull(id, "id");
        Objects.requireNonNull(symbol, "symbol");
        Objects.requireNonNull(metresPerUnit, "metresPerUnit");
        if (metresPerUnit.numerator().signum() <= 0) {
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT,
                    "metresPerUnit must be positive."
            );
        }
    }

    public static UnitDefinition linear(
            String id,
            String symbol,
            String scale
    ) {
        return new UnitDefinition(
                id,
                symbol,
                Rational.parse(scale)
        );
    }

    public static UnitDefinition linear(
            String id,
            String symbol,
            long numerator,
            long denominator
    ) {
        return new UnitDefinition(
                id,
                symbol,
                Rational.of(numerator, denominator)
        );
    }
}
