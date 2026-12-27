package io.github.omcoskun.converttools.coordinates.model;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;

/** North, east and down from the origin of a {@code LocalFrame}, in metres. */
public record NedCoordinate(double north, double east, double down) {
    public NedCoordinate {
        if (!Double.isFinite(north)
                || !Double.isFinite(east)
                || !Double.isFinite(down)) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER,
                    "North, east and down must be finite."
            );
        }
    }
}
