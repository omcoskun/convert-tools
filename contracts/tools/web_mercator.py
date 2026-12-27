"""Reference values for EPSG:3857 (WGS 84 / Pseudo-Mercator).

Independent of the code under test: 60-digit decimal arithmetic and the form
y = a ln((1 + sin(phi)) / cos(phi)) of the defining formula (EPSG Guidance
Note 7-2, method 1024), while the JavaScript and Java cores use asinh(tan(phi))
in double precision. The result is limited to the square of the projection, as
in the cores: 85.0511287798066 degrees lies 13 nm outside it.

stdin:  "latitude longitude" per line (degrees, read as doubles)
stdout: "x y" per line (metres, 12 decimals)
"""

import sys
from decimal import Decimal, getcontext

getcontext().prec = 60
A = 6378137
SMALLEST = Decimal(10) ** -58


def arctan_inverse(n: int) -> Decimal:
    """arctan(1 / n) by its power series."""
    power = total = Decimal(1) / n
    k = 1
    while abs(power) > SMALLEST:
        power = -power / (n * n)
        k += 2
        total += power / k
    return total


PI = 4 * (4 * arctan_inverse(5) - arctan_inverse(239))


def sine_cosine(x: Decimal) -> "tuple[Decimal, Decimal]":
    sine, cosine = Decimal(0), Decimal(0)
    term, k = Decimal(1), 0
    while abs(term) > SMALLEST:
        cosine += term
        term = term * x / (k + 1)
        sine += term
        term = -term * x / (k + 2)
        k += 2
    return sine, cosine


def main() -> None:
    limit = A * PI
    for line in sys.stdin:
        latitude, longitude = (Decimal(float(token)) for token in line.split())
        sine, cosine = sine_cosine(latitude * PI / 180)
        x = A * longitude * PI / 180
        y = max(-limit, min(limit, A * ((1 + sine) / cosine).ln()))
        sys.stdout.write(f"{x:.12f} {y:.12f}\n")


if __name__ == "__main__":
    main()
