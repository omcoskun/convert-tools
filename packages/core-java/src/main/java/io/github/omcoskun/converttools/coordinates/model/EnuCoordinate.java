package io.github.omcoskun.converttools.coordinates.model;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;

/** East, north and up from the origin of a {@code LocalFrame}, in metres. */
public record EnuCoordinate(double east, double north, double up) {
    public EnuCoordinate {
        if (!Double.isFinite(east)
                || !Double.isFinite(north)
                || !Double.isFinite(up)) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER,
                    "East, north and up must be finite."
            );
        }
    }
}
