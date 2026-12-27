package io.github.omcoskun.converttools.geodesy;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import java.util.Objects;

/**
 * An ellipsoid of revolution, defined by its semi-major axis a and its
 * flattening f (negative for a prolate one). The semi-minor axis b is only a
 * check: it must agree with a (1 - f) to 1.6e-7 a, about 1 m on the Earth, and
 * the calculations derive their own b from a and f.
 *
 * <p>Any f between -1 and 1 is accepted, but the geodesic series are of sixth
 * order in f and are meant for small flattenings. Largest error measured in
 * the distance on an ellipsoid of the Earth's size, against GeographicLib's
 * exact solution (GeodSolve -E):
 * <ul>
 *   <li>|f| up to 0.02: 3e-8 m (every Earth ellipsoid is near 0.0034);</li>
 *   <li>|f| = 0.05: 5e-6 m;</li>
 *   <li>|f| = 0.1: 0.8 mm;</li>
 *   <li>|f| = 0.2: 0.16 m;</li>
 *   <li>|f| = 0.5: 390 m.</li>
 * </ul>
 *
 * @param id name repeated in the results
 * @param semiMajorAxisMetres a, the equatorial radius
 * @param flattening f = (a - b) / a, see above for the accuracy
 * @param semiMinorAxisMetres b, the polar radius
 */
public record Ellipsoid(
        String id,
        double semiMajorAxisMetres,
        double flattening,
        double semiMinorAxisMetres
) {
    public static final Ellipsoid WGS84 = new Ellipsoid(
            "WGS84",
            6_378_137.0,
            1.0 / 298.257223563,
            6_356_752.314245179
    );

    // How far a given b may be from a (1 - f), as a fraction of a: about 1 m
    // on the Earth, so that a b rounded to the metre in a table still passes.
    private static final double SEMI_MINOR_AXIS_TOLERANCE = 1.6e-7;

    public Ellipsoid {
        Objects.requireNonNull(id, "id");
        if (
                !Double.isFinite(semiMajorAxisMetres) ||
                !Double.isFinite(semiMinorAxisMetres) ||
                !Double.isFinite(flattening) ||
                semiMajorAxisMetres <= 0 ||
                semiMinorAxisMetres <= 0 ||
                flattening <= -1 ||
                flattening >= 1
        ) {
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT, "Ellipsoid parameters are invalid.");
        }
        double expected = semiMajorAxisMetres * (1 - flattening);
        if (Math.abs(semiMinorAxisMetres - expected) > semiMajorAxisMetres * SEMI_MINOR_AXIS_TOLERANCE) {
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT,
                    "semiMinorAxisMetres does not match semiMajorAxisMetres * (1 - flattening).");
        }
    }
}
