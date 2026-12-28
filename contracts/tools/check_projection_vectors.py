"""Judges grid-factors.csv, local-frame.csv, turkiye-tm.csv and wgs84-proj.csv.

Independent of the library under test and of the tools the expected values come
from (GeographicLib, PROJ): 50-digit decimal arithmetic and other formulas.

- Transverse Mercator: no series. The projection is the function that is
  analytic in w = psi + i lambda (psi: isometric latitude) and equals the
  meridian arc on the central meridian. Newton's method finds the complex
  latitude phi with psi(phi) = w; northing + i easting = k0 M(phi), and its
  derivative by w, k0 a cos(phi) / sqrt(1 - e^2 sin(phi)^2), gives the scale and
  the convergence. (GeographicLib and PROJ use Krueger's series or elliptic
  functions.)
- UPS: polar stereographic, scale = rho / (radius of the parallel).
- ECEF and local frame: the definition of geodetic coordinates, and one rotation.
- Inverse rows are judged by projecting the expected result forward again.

Every input is read as the double nearest to its text, as the library reads it.

Usage: python3 contracts/tools/check_projection_vectors.py [DIRECTORY]
Prints the largest difference per group of rows. Exit status 1 if one is larger
than half the tolerance of its row: then the file cannot carry that tolerance.
Python's standard library only; about ten seconds.
"""

import csv
import math
import sys
from decimal import Decimal as D
from decimal import getcontext
from pathlib import Path

getcontext().prec = 50
SMALL = D(10) ** -48


def arctan_inverse(n):
    """arctan(1 / n) by its power series."""
    power = total = D(1) / n
    k = 1
    while abs(power) > SMALL:
        power = -power / (n * n)
        k += 2
        total += power / k
    return total


PI = 4 * (4 * arctan_inverse(5) - arctan_inverse(239))
DEGREE = PI / 180


def sincos(x):
    """Sine and cosine of a real angle in radians."""
    turns = (x / (PI / 2)).to_integral_value()
    r = (x - turns * PI / 2) / 8
    # Taylor series of cos(r) - 1 and sin(r), then three doublings.
    sine, cosine_1 = r, D(0)
    term, k = r, 1
    while abs(term) > SMALL * SMALL:
        even = -term * r / (k + 1)
        term = even * r / (k + 2)
        cosine_1 += even
        sine += term
        k += 2
    for _ in range(3):
        sine, cosine_1 = 2 * sine * (1 + cosine_1), -2 * sine * sine
    cosine = 1 + cosine_1
    quarter = int(turns) % 4
    return [(sine, cosine), (cosine, -sine), (-sine, -cosine), (-cosine, sine)][quarter]


def atan2(y, x):
    """Angle of the vector (x, y) in radians: a double, then Newton's method."""
    radius = (x * x + y * y).sqrt()
    if radius == 0:
        return D(0)
    angle = D(math.atan2(float(y / radius), float(x / radius)))
    for _ in range(3):
        sine, cosine = sincos(angle)
        # Adds sin(true angle - angle).
        angle += (y * cosine - x * sine) / radius
    return angle


# Complex numbers as pairs (real, imaginary).
def mul(a, b):
    return (a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0])


def div(a, b):
    size = b[0] * b[0] + b[1] * b[1]
    return ((a[0] * b[0] + a[1] * b[1]) / size, (a[1] * b[0] - a[0] * b[1]) / size)


def scaled(factor, a):
    return (factor * a[0], factor * a[1])


def plus(a, b):
    return (a[0] + b[0], a[1] + b[1])


def one_minus(a):
    return (1 - a[0], -a[1])


def square_root(a):
    """The root with a real part >= 0."""
    size = (a[0] * a[0] + a[1] * a[1]).sqrt()
    if a[0] >= 0:
        real = ((size + a[0]) / 2).sqrt()
        return (real, a[1] / (2 * real))
    imaginary = ((size - a[0]) / 2).sqrt()
    if a[1] < 0:
        imaginary = -imaginary
    return (a[1] / (2 * imaginary), imaginary)


def logarithm(a):
    return ((a[0] * a[0] + a[1] * a[1]).ln() / 2, atan2(a[1], a[0]))


def artanh(a):
    return scaled(D("0.5"), logarithm(div((1 + a[0], a[1]), one_minus(a))))


class Ellipsoid:
    def __init__(self, a, inverse_flattening):
        self.a = D(a)
        f = 1 / D(inverse_flattening)
        self.e2 = f * (2 - f)
        self.e = self.e2.sqrt()

    def isometric(self, sine):
        """Isometric latitude of a complex sin(phi)."""
        first, second = artanh(sine), artanh(scaled(self.e, sine))
        return (first[0] - self.e * second[0], first[1] - self.e * second[1])

    def meridian_arc(self, sine, cosine):
        """Length from the equator to a complex latitude, by the binomial series
        of (1 - e^2 sin^2)^(-3/2); each term is about e^2 = 1/150 of the last."""
        # arcsin(s) = -i log(cos + i sin)
        log = logarithm((cosine[0] - sine[1], cosine[1] + sine[0]))
        integral = (log[1], -log[0])  # of sin^0
        total, factor, k = integral, D(1), 0
        power = mul(sine, cosine)  # cos sin^(2k-1)
        square = mul(sine, sine)
        while True:
            k += 1
            integral = scaled(1 / D(2 * k), plus(scaled(D(2 * k - 1), integral), scaled(D(-1), power)))
            power = mul(power, square)
            factor *= self.e2 * (2 * k + 1) / (2 * k)
            term = scaled(factor, integral)
            total = plus(total, term)
            if abs(term[0]) + abs(term[1]) < SMALL:
                return scaled(self.a * (1 - self.e2), total)

    def transverse_mercator(self, latitude, longitude_difference):
        """x, y, convergence in degrees and scale for k0 = 1, not at a pole."""
        sine, cosine = sincos(latitude * DEGREE)
        w = (self.isometric((sine, D(0)))[0], longitude_difference * DEGREE)
        # Start: the sphere, tanh(w).
        sin_l, cos_l = sincos(w[1])
        grow = w[0].exp()
        sinh, cosh = (grow - 1 / grow) / 2, (grow + 1 / grow) / 2
        s = div((sinh * cos_l, cosh * sin_l), (cosh * cos_l, sinh * sin_l))
        for _ in range(12):
            wrong = self.isometric(s)
            wrong = (wrong[0] - w[0], wrong[1] - w[1])
            square = mul(s, s)
            slope = div((1 - self.e2, D(0)), mul(one_minus(square), one_minus(scaled(self.e2, square))))
            step = div(wrong, slope)
            s = (s[0] - step[0], s[1] - step[1])
            if abs(step[0]) + abs(step[1]) < D(10) ** -28:  # squared by the last step
                break
        else:
            raise ArithmeticError(f"no convergence at {latitude} {longitude_difference}")
        square = mul(s, s)
        c = square_root(one_minus(square))
        y, x = self.meridian_arc(s, c)
        slope = div(c, square_root(one_minus(scaled(self.e2, square))))
        parallel = cosine / (1 - self.e2 * sine * sine).sqrt()
        size = (slope[0] * slope[0] + slope[1] * slope[1]).sqrt()
        return x, y, -atan2(slope[1], slope[0]) / DEGREE, size / parallel

    def polar_stereographic_scale(self, latitude, k0):
        """Scale at `latitude` > 0, for the projection around the north pole."""
        limit = 2 / ((1 + self.e) ** (1 + self.e) * (1 - self.e) ** (1 - self.e)).sqrt()
        colatitude = (90 - latitude) * DEGREE
        if colatitude == 0:
            return k0
        cosine, sine = sincos(colatitude)
        # exp(-psi) = tan(colatitude / 2) ((1 + e sin) / (1 - e sin))^(e / 2)
        t = cosine / (1 + sine) * ((1 + self.e * sine) / (1 - self.e * sine)) ** (self.e / 2)
        return k0 * limit * t * (1 - self.e2 * sine * sine).sqrt() / cosine

    def polar_stereographic(self, latitude, longitude, k0):
        """x, y from the pole of the hemisphere of `latitude`, not at a pole."""
        sine, cosine = sincos(abs(latitude) * DEGREE)
        sin_l, cos_l = sincos(longitude * DEGREE)
        parallel = self.a * cosine / (1 - self.e2 * sine * sine).sqrt()
        rho = parallel * self.polar_stereographic_scale(abs(latitude), k0)
        return rho * sin_l, rho * (cos_l if latitude < 0 else -cos_l)

    def geocentric(self, latitude, longitude, height):
        sine, cosine = sincos(latitude * DEGREE)
        sin_l, cos_l = sincos(longitude * DEGREE)
        normal = self.a / (1 - self.e2 * sine * sine).sqrt()
        across = (normal + height) * cosine
        return (across * cos_l, across * sin_l, (normal * (1 - self.e2) + height) * sine)

    def local(self, origin, point):
        """East, north, up of `point` in the frame at `origin`."""
        x, y, z = (p - o for p, o in zip(self.geocentric(*point), self.geocentric(*origin)))
        sine, cosine = sincos(origin[0] * DEGREE)
        sin_l, cos_l = sincos(origin[1] * DEGREE)
        outward = cos_l * x + sin_l * y
        return (cos_l * y - sin_l * x, cosine * z - sine * outward, sine * z + cosine * outward)


WGS84 = Ellipsoid(6378137, "298.257223563")


def read(path):
    with open(path, newline="", encoding="utf-8") as file:
        return list(csv.DictReader(file))


def number(text):
    """The value of the double that the library gets from this text."""
    return D(float(text))


def length(values):
    return sum((value * value for value in values), D(0)).sqrt()


def turn(degrees):
    """Difference of two bearings, in -180 to 180."""
    return degrees - 360 * (degrees / 360).to_integral_value()


class Report:
    def __init__(self):
        self.largest = {}
        self.failed = False

    def add(self, group, row, difference, tolerance):
        difference = abs(difference)
        if difference > D(tolerance) / 2:
            self.failed = True
        count, old, _, _ = self.largest.get(group, (0, D(-1), "", ""))
        if difference > old:
            self.largest[group] = (count + 1, difference, row["id"], tolerance)
        else:
            self.largest[group] = (count + 1, *self.largest[group][1:])

    def print(self):
        for group, (count, difference, name, tolerance) in self.largest.items():
            print(f"{group}: {count} rows, largest {difference:.2e} ({name}), tolerance {tolerance}")


def grid_factors(rows, report):
    for row in rows:
        latitude, longitude = number(row["latitude"]), number(row["longitude"])
        zone = int(row["expected_zone"])
        south = row["expected_hemisphere"] == "S"
        if zone == 0:
            convergence = -longitude if south else longitude
            scale = WGS84.polar_stereographic_scale(abs(latitude), D("0.994"))
        else:
            east = turn(longitude - (6 * zone - 183))
            _, _, convergence, scale = WGS84.transverse_mercator(latitude, east)
            scale *= D("0.9996")
        kind = "UPS" if zone == 0 else "UTM"
        tool = "standard" if row["zone"] == "" else "forced"
        report.add(
            f"grid-factors {kind} {tool} convergence, degrees", row,
            turn(D(row["expected_convergence_degrees"]) - convergence), row["tolerance_convergence_degrees"],
        )
        report.add(f"grid-factors {kind} {tool} scale", row, D(row["expected_scale"]) - scale, row["tolerance_scale"])


def local_frame(rows, report):
    for row in rows:
        origin = [number(row[f"origin_{name}"]) for name in ("latitude", "longitude", "height")]
        forward = row["direction"] == "forward"
        read_point = number if forward else D
        prefix = "" if forward else "expected_"
        point = [read_point(row[prefix + name]) for name in ("latitude", "longitude", "height")]
        exact = WGS84.local(origin, point)
        given = [D(row["expected_" + name]) if forward else number(row[name]) for name in ("east", "north", "up")]
        difference = length([one - other for one, other in zip(given, exact)])
        report.add(f"local-frame {row['direction']}, metres", row, difference, row["tolerance_metres"])


def turkiye_tm(rows, catalogue, report):
    parameters = {row["code"]: row for row in catalogue}
    for row in rows:
        crs = parameters[row["crs"]]
        ellipsoid = Ellipsoid(crs["semi_major_axis"], crs["inverse_flattening"])
        forward = row["direction"] == "forward"
        latitude = number(row["latitude"]) if forward else D(row["expected_latitude"])
        longitude = number(row["longitude"]) if forward else D(row["expected_longitude"])
        x, y, _, scale = ellipsoid.transverse_mercator(latitude, longitude - D(crs["central_meridian"]))
        k0 = D(crs["scale"])
        exact = (k0 * y + D(crs["false_northing"]), k0 * x + D(crs["false_easting"]))
        given = [D(row["expected_" + name]) if forward else number(row[name]) for name in ("northing", "easting")]
        difference = length([one - other for one, other in zip(given, exact)])
        # On the ground for inverse rows.
        report.add(
            f"turkiye-tm {crs['datum']} {row['direction']}, metres", row,
            difference if forward else difference / (k0 * scale), row["tolerance_metres"],
        )


def wgs84_proj(rows, report):
    for row in rows:
        code = int(row["crs"][5:])
        latitude, longitude = number(row["latitude"]), number(row["longitude"])
        axes = "xy"
        if code == 4978:
            kind, axes = "ECEF", "xyz"
            exact = WGS84.geocentric(latitude, longitude, number(row["height"]))
        elif code in (5041, 5042):
            kind = "UPS"
            x, y = WGS84.polar_stereographic(latitude, longitude, D("0.994"))
            exact = (2000000 + x, 2000000 + y)
        else:
            kind = "UTM"
            x, y, _, _ = WGS84.transverse_mercator(latitude, turn(longitude - (6 * (code % 100) - 183)))
            k0 = D("0.9996")
            exact = (500000 + k0 * x, (10000000 if code > 32700 else 0) + k0 * y)
        difference = length([D(row[axis]) - value for axis, value in zip(axes, exact)])
        report.add(f"wgs84-proj {kind}, metres", row, difference, row["tolerance_metres"])


def main():
    contracts = Path(__file__).resolve().parent.parent
    if len(sys.argv) > 1:
        contracts = Path(sys.argv[1])
    vectors = contracts / "test-vectors"
    report = Report()
    grid_factors(read(vectors / "grid-factors.csv"), report)
    local_frame(read(vectors / "local-frame.csv"), report)
    turkiye_tm(read(vectors / "turkiye-tm.csv"), read(contracts / "turkiye-crs.csv"), report)
    wgs84_proj(read(vectors / "wgs84-proj.csv"), report)
    report.print()
    return 1 if report.failed else 0


if __name__ == "__main__":
    sys.exit(main())
