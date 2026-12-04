package io.github.omcoskun.converttools.coordinates.model;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;

/** Geodetic latitude, longitude and ellipsoidal height on WGS 84. */
public record GeodeticCoordinate(
        double latitude,
        double longitude,
        double height
) {
    public GeodeticCoordinate {
        if (!Double.isFinite(latitude) || latitude < -90 || latitude > 90) {
            throw new ConvertToolsException(ErrorCode.LATITUDE_OUT_OF_RANGE,
                    "Latitude must be between -90 and 90."
            );
        }
        if (!Double.isFinite(longitude)
                || longitude < -180
                || longitude > 180) {
            throw new ConvertToolsException(ErrorCode.LONGITUDE_OUT_OF_RANGE,
                    "Longitude must be between -180 and 180."
            );
        }
        if (!Double.isFinite(height)) {
            throw new ConvertToolsException(ErrorCode.INVALID_NUMBER,
                    "Height must be finite."
            );
        }
    }
}
