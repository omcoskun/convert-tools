package io.github.omcoskun.converttools.coordinates.core;

/**
 * Conformal latitude χ of an ellipsoid, as tangents: tan χ from tan φ and
 * back. Port of GeographicLib 2.7 {@code Math::taupf} and {@code Math::tauf}
 * ({@code src/Math.cpp}; MIT/X11 licence, Copyright (c) Charles Karney
 * 2008-2024); C. F. F. Karney, "Transverse Mercator with an accuracy of a few
 * nanometers", J. Geodesy 85(8), 475–485 (2011), Eqs. 7–9 and 19–21.
 *
 * <p>The eccentricity carries a sign: √(e²) for an oblate ellipsoid,
 * −√(−e²) for a prolate one.
 */
final class ConformalLatitude {
    private ConformalLatitude() {
    }

    static double signedEccentricity(double flattening) {
        double squared = flattening * (2 - flattening);
        return squared < 0 ? -Math.sqrt(-squared) : Math.sqrt(squared);
    }

    /** tan χ from tan φ. */
    static double tangent(double tau, double eccentricity) {
        if (!Double.isFinite(tau)) {
            return tau;
        }
        double tau1 = Math.hypot(1, tau);
        double sigma = Math.sinh(eatanhe(tau / tau1, eccentricity));
        return Math.hypot(1, sigma) * tau - sigma * tau1;
    }

    /** tan φ from tan χ, by Newton's method. */
    static double inverseTangent(
            double taup,
            double eccentricity,
            double eccentricitySquared
    ) {
        double e2m = 1 - eccentricitySquared;
        double epsilon = Math.ulp(1.0);
        double tolerance = Math.sqrt(epsilon) / 10;
        double tauMaximum = 2 / Math.sqrt(epsilon);
        double tau = Math.abs(taup) > 70
                ? taup * Math.exp(eatanhe(1, eccentricity))
                : taup / e2m;
        double stepTolerance = tolerance * Math.max(1, Math.abs(taup));
        if (!(Math.abs(tau) < tauMaximum)) {
            return tau;
        }
        for (int iteration = 0; iteration < 5; iteration++) {
            double estimate = tangent(tau, eccentricity);
            double delta = (taup - estimate) * (1 + e2m * tau * tau)
                    / (e2m * Math.hypot(1, tau) * Math.hypot(1, estimate));
            tau += delta;
            if (!(Math.abs(delta) >= stepTolerance)) {
                break;
            }
        }
        return tau;
    }

    /** e · atanh(e x), which is −√(−e²) · atan(√(−e²) x) for e² below 0. */
    static double eatanhe(double x, double eccentricity) {
        return eccentricity > 0
                ? eccentricity * Angles.atanh(eccentricity * x)
                : -eccentricity * Math.atan(eccentricity * x);
    }
}
