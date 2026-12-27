package io.github.omcoskun.converttools.coordinates.turkiye;

import io.github.omcoskun.converttools.coordinates.model.CrsPoint;

import java.util.Objects;

/**
 * A point of {@link TurkiyeCrs#transform} and how it was reached.
 *
 * @param point          the position in the target system
 * @param operation      "EPSG:5261" when the datum changed between TUREF and
 *                       WGS 84, else null
 * @param accuracyMetres what EPSG states for that operation, 1; 0 within one
 *                       datum, where only the conversion itself took place
 */
public record TurkiyeTransformation(
        CrsPoint point,
        String operation,
        double accuracyMetres
) {
    public TurkiyeTransformation {
        Objects.requireNonNull(point, "point");
    }
}
