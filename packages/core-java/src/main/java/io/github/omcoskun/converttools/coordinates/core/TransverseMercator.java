package io.github.omcoskun.converttools.coordinates.core;

import io.github.omcoskun.converttools.geodesy.Ellipsoid;

/**
 * Transverse Mercator projection of one ellipsoid with one scale on the
 * central meridian, for use inside the library: {@code UtmUps} and
 * {@code TurkiyeCrs} are the public calls. It checks nothing and adds no false
 * origin.
 *
 * <p>Krüger's series to sixth order in the third flattening n, as given by
 * C. F. F. Karney, "Transverse Mercator with an accuracy of a few nanometers",
 * J. Geodesy 85(8), 475–485 (2011), arXiv:1002.1417. Within 3900 km of the
 * central meridian the series error is below 5 nm on an Earth ellipsoid.
 * Convergence and scale are a port of GeographicLib 2.7
 * ({@code TransverseMercator::Forward} in {@code src/TransverseMercator.cpp};
 * MIT/X11 licence, Copyright (c) Charles Karney 2008-2023). Same algorithm as
 * the JavaScript core's {@code projections/transverse-mercator.js}.
 */
public final class TransverseMercator {
    private final double eccentricitySquared;
    private final double eccentricity;
    private final double scale;
    private final double scaledRadius;
    // Rectifying radius divided by the semi-major axis.
    private final double radiusRatio;
    private final double poleScale;
    private final double[] alpha;
    private final double[] beta;

    /**
     * @param ellipsoid any ellipsoid with a small flattening
     * @param scale     scale on the central meridian, 0.9996 for UTM
     */
    public TransverseMercator(Ellipsoid ellipsoid, double scale) {
        double f = ellipsoid.flattening();
        double n = f / (2 - f);
        this.eccentricitySquared = f * (2 - f);
        this.eccentricity = ConformalLatitude.signedEccentricity(f);
        this.scale = scale;

        // Karney (2011) Eq. 29: A = a / (1 + n) · (1 + n²/4 + n⁴/64 + n⁶/256 + …)
        double series = polynomial(
                new double[]{1, 0, 1.0 / 4, 0, 1.0 / 64, 0, 1.0 / 256}, n);
        this.scaledRadius =
                ellipsoid.semiMajorAxisMetres() / (1 + n) * series * scale;
        this.radiusRatio = series / (1 + n);
        this.poleScale = (1 - f)
                * Math.exp(ConformalLatitude.eatanhe(1, eccentricity));

        // Karney (2011) Eq. 35, terms through n⁶. alpha[j] = α_j.
        this.alpha = new double[]{
                0,
                polynomial(new double[]{0, 1.0 / 2, -2.0 / 3, 5.0 / 16, 41.0 / 180,
                        -127.0 / 288, 7891.0 / 37800}, n),
                polynomial(new double[]{0, 0, 13.0 / 48, -3.0 / 5, 557.0 / 1440,
                        281.0 / 630, -1983433.0 / 1935360}, n),
                polynomial(new double[]{0, 0, 0, 61.0 / 240, -103.0 / 140,
                        15061.0 / 26880, 167603.0 / 181440}, n),
                polynomial(new double[]{0, 0, 0, 0, 49561.0 / 161280,
                        -179.0 / 168, 6601661.0 / 7257600}, n),
                polynomial(new double[]{0, 0, 0, 0, 0, 34729.0 / 80640,
                        -3418889.0 / 1995840}, n),
                polynomial(new double[]{0, 0, 0, 0, 0, 0, 212378941.0 / 319334400}, n)
        };

        // Karney (2011) Eq. 36, terms through n⁶. beta[j] = β_j.
        this.beta = new double[]{
                0,
                polynomial(new double[]{0, 1.0 / 2, -2.0 / 3, 37.0 / 96, -1.0 / 360,
                        -81.0 / 512, 96199.0 / 604800}, n),
                polynomial(new double[]{0, 0, 1.0 / 48, 1.0 / 15, -437.0 / 1440,
                        46.0 / 105, -1118711.0 / 3870720}, n),
                polynomial(new double[]{0, 0, 0, 17.0 / 480, -37.0 / 840,
                        -209.0 / 4480, 5569.0 / 90720}, n),
                polynomial(new double[]{0, 0, 0, 0, 4397.0 / 161280, -11.0 / 504,
                        -830251.0 / 7257600}, n),
                polynomial(new double[]{0, 0, 0, 0, 0, 4583.0 / 161280,
                        -108847.0 / 3991680}, n),
                polynomial(new double[]{0, 0, 0, 0, 0, 0, 20648693.0 / 638668800}, n)
        };
    }

    private static double polynomial(double[] coefficients, double x) {
        double result = 0;
        for (int k = coefficients.length - 1; k >= 0; k--) {
            result = result * x + coefficients[k];
        }
        return result;
    }

    private static boolean isNegative(double value) {
        return Double.doubleToRawLongBits(value) < 0;
    }

    /** {x, y} in metres, east and north of the central meridian on the equator. */
    public double[] forward(
            double centralLongitude,
            double latitude,
            double longitude
    ) {
        Reduced point = Reduced.of(centralLongitude, latitude, longitude);
        double[] phi = Angles.sincosd(point.latitude());
        double[] lambda = Angles.sincosd(point.longitude());
        double xip;
        double etap;
        if (point.latitude() != 90) {
            double taup = ConformalLatitude.tangent(phi[0] / phi[1], eccentricity);
            xip = Math.atan2(taup, lambda[1]);
            etap = Angles.asinh(lambda[0] / Math.hypot(taup, lambda[1]));
        } else {
            xip = Math.PI / 2;
            etap = 0;
        }

        double xi = xip;
        double eta = etap;
        for (int j = 1; j <= 6; j++) {
            xi += alpha[j] * Math.sin(2 * j * xip) * Math.cosh(2 * j * etap);
            eta += alpha[j] * Math.cos(2 * j * xip) * Math.sinh(2 * j * etap);
        }
        return new double[]{
                scaledRadius * eta * point.longitudeSign(),
                scaledRadius * (point.backside() ? Math.PI - xi : xi)
                        * point.latitudeSign()
        };
    }

    /** {latitude, longitude} in degrees; the inverse of {@link #forward}. */
    public double[] inverse(double centralLongitude, double x, double y) {
        double xi = y / scaledRadius;
        double eta = x / scaledRadius;
        double xiSign = isNegative(xi) ? -1 : 1;
        double etaSign = isNegative(eta) ? -1 : 1;
        xi *= xiSign;
        eta *= etaSign;
        boolean backside = xi > Math.PI / 2;
        if (backside) {
            xi = Math.PI - xi;
        }

        double xip = xi;
        double etap = eta;
        for (int j = 1; j <= 6; j++) {
            xip -= beta[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
            etap -= beta[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
        }

        double s = Math.sinh(etap);
        double c = Math.max(0, Math.cos(xip));
        double r = Math.hypot(s, c);
        double latitude;
        double longitude;
        if (r != 0) {
            longitude = Angles.atan2d(s, c);
            latitude = Angles.atand(ConformalLatitude.inverseTangent(
                    Math.sin(xip) / r, eccentricity, eccentricitySquared));
        } else {
            latitude = 90;
            longitude = 0;
        }
        latitude *= xiSign;
        if (backside) {
            longitude = 180 - longitude;
        }
        longitude *= etaSign;
        return new double[]{
                latitude,
                Angles.angNormalize(longitude + centralLongitude)
        };
    }

    /**
     * {convergence in degrees, scale} at a point. The convergence is the
     * bearing of grid north, clockwise from true north.
     */
    public double[] factors(
            double centralLongitude,
            double latitude,
            double longitude
    ) {
        Reduced point = Reduced.of(centralLongitude, latitude, longitude);
        double[] phi = Angles.sincosd(point.latitude());
        double[] lambda = Angles.sincosd(point.longitude());
        double xip;
        double etap;
        double gamma;
        double k;
        if (point.latitude() != 90) {
            // Convergence and scale of the Gauss-Schreiber projection.
            double tau = phi[0] / phi[1];
            double taup = ConformalLatitude.tangent(tau, eccentricity);
            double radius = Math.hypot(taup, lambda[1]);
            xip = Math.atan2(taup, lambda[1]);
            etap = Angles.asinh(lambda[0] / radius);
            gamma = Angles.atan2d(
                    lambda[0] * taup, lambda[1] * Math.hypot(1, taup));
            k = Math.sqrt(1 - eccentricitySquared
                    + eccentricitySquared * phi[1] * phi[1])
                    * Math.hypot(1, tau) / radius;
        } else {
            xip = Math.PI / 2;
            etap = 0;
            gamma = point.longitude();
            k = poleScale;
        }

        // What Krüger's series adds: its derivative with respect to ξ′ + iη′.
        double real = 1;
        double imaginary = 0;
        for (int j = 1; j <= 6; j++) {
            double factor = 2 * j * alpha[j];
            real += factor * Math.cos(2 * j * xip) * Math.cosh(2 * j * etap);
            imaginary -= factor * Math.sin(2 * j * xip) * Math.sinh(2 * j * etap);
        }
        gamma -= Angles.atan2d(imaginary, real);
        k *= radiusRatio * Math.hypot(real, imaginary);

        if (point.backside()) {
            gamma = 180 - gamma;
        }
        return new double[]{
                Angles.angNormalize(
                        gamma * point.latitudeSign() * point.longitudeSign()),
                k * scale
        };
    }

    /**
     * A point moved by symmetry to where latitude and longitude, counted from
     * the central meridian, are both in 0…90.
     */
    private record Reduced(
            double latitude,
            double longitude,
            double latitudeSign,
            double longitudeSign,
            boolean backside
    ) {
        static Reduced of(
                double centralLongitude,
                double latitude,
                double longitude
        ) {
            double lon = Angles.angDiff(centralLongitude, longitude);
            double latitudeSign = isNegative(latitude) ? -1 : 1;
            double longitudeSign = isNegative(lon) ? -1 : 1;
            double lat = latitude * latitudeSign;
            lon *= longitudeSign;
            boolean backside = lon > 90;
            if (backside) {
                if (lat == 0) {
                    latitudeSign = -1;
                }
                lon = 180 - lon;
            }
            return new Reduced(lat, lon, latitudeSign, longitudeSign, backside);
        }
    }
}
