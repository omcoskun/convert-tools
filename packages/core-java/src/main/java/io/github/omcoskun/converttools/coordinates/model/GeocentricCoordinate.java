package io.github.omcoskun.converttools.coordinates.model;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;

/** Earth-Centred Earth-Fixed Cartesian coordinate on WGS 84, in metres. */
public record GeocentricCoordinate(double x, double y, double z) {
    public GeocentricCoordinate {
        if (!Double.isFinite(x) || !Double.isFinite(y) || !Double.isFinite(z)) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER,
                    "Geocentric coordinates must be finite."
            );
        }
    }
}
