# Third-party notices

convert-tools has no run-time dependency. Parts of its source code are
translations of code from GeographicLib, and its table of coordinate reference
systems is made from the EPSG dataset. This file names those parts and gives
their terms. It is about third-party parts only and does not set a licence for
convert-tools itself.

The same file is in the repository root, in the npm package
(`@omcoskun/convert-tools`) and in the jar (`META-INF/THIRD_PARTY_NOTICES.md`).

## 1. GeographicLib

- Author: Charles Karney
- C++ library: <https://github.com/geographiclib/geographiclib>, version 2.7
  unless the table says otherwise
- JavaScript library (geographiclib-js):
  <https://github.com/geographiclib/geographiclib-js>
- Licence: MIT

What was ported, and where it is. The JavaScript files are in the npm package
under `src/`, and once more as CommonJS under `dist/cjs/`; the Java files are
compiled into the jar. The code was changed to fit this library: plain
functions, its own error codes and input checks.

- **Angle arithmetic in degrees (`sincosd`, `atan2d`, `AngNormalize`, `AngDiff`, ...).**
  From `Math` (geographiclib-js `geodesic/Math.js`, C++ `Math.hpp`).
  - `packages/core-js/src/geodesy/core/angles.js`
  - `packages/core-java/src/main/java/io/github/omcoskun/converttools/coordinates/core/Angles.java`
- **Conformal latitude and its inverse.**
  From `Math::taupf`, `Math::tauf`.
  - `packages/core-js/src/geodesy/core/ellipsoid.js`
  - `packages/core-java/src/main/java/io/github/omcoskun/converttools/coordinates/core/ConformalLatitude.java`
- **Geodesics on an ellipsoid of revolution, inverse and direct, with the series coefficients.**
  From `Geodesic`, `GeodesicLine` (geographiclib-js `geodesic/Geodesic.js`, `geodesic/GeodesicLine.js`, and the C++ classes); tolerances and iteration limits of version 2.8.
  - `packages/core-js/src/geodesy/measurement/geodesic-series.js`
  - `packages/core-js/src/geodesy/measurement/geodesic-inverse.js`
  - `packages/core-js/src/geodesy/measurement/geodesic-direct.js`
  - `packages/core-java/src/main/java/io/github/omcoskun/converttools/geodesy/GeodesicEngine.java`
  - `packages/core-java/src/main/java/io/github/omcoskun/converttools/geodesy/Geodesic.java`
- **Geocentric (ECEF) to geodetic coordinates.**
  From `Geocentric::IntReverse`.
  - `packages/core-js/src/geodesy/core/geocentric.js`
  - `packages/core-java/src/main/java/io/github/omcoskun/converttools/coordinates/projection/Geocentric.java`
- **Local frame around an origin (east-north-up).**
  From `LocalCartesian`, `Geocentric::Rotation`.
  - `packages/core-js/src/geodesy/local-frame.js`
  - `packages/core-java/src/main/java/io/github/omcoskun/converttools/coordinates/projection/LocalFrame.java`
- **Ellipsoidal coordinates of a triaxial ellipsoid.**
  From `Triaxial::Ellipsoid3`.
  - `packages/core-js/src/geodesy/triaxial/ellipsoid3.js`
  - `packages/core-java/src/main/java/io/github/omcoskun/converttools/geodesy/TriaxialEngine.java`
- **MGRS lettering, limits, truncation and band check.**
  From `MGRS::CheckCoords`, `MGRS::UTMRow`, `MGRS::Forward`, `MGRS::Reverse`.
  - `packages/core-js/src/geodesy/grids/mgrs.js`
  - `packages/core-java/src/main/java/io/github/omcoskun/converttools/coordinates/grid/Mgrs.java`
- **Transverse Mercator: signs and the far side, convergence and scale.**
  From `TransverseMercator::Forward`.
  - `packages/core-js/src/geodesy/projections/transverse-mercator.js`
  - `packages/core-java/src/main/java/io/github/omcoskun/converttools/coordinates/core/TransverseMercator.java`
- **UTM zone and latitude band; polar stereographic radius, convergence and scale.**
  From `UTMUPS::StandardZone`, `MGRS::LatitudeBand`, `PolarStereographic::Forward`.
  - `packages/core-js/src/geodesy/projections/utm-ups.js`
  - `packages/core-java/src/main/java/io/github/omcoskun/converttools/coordinates/projection/UtmUps.java`
- **GARS encoding.**
  From `GARS::Forward`.
  - `packages/core-js/src/geodesy/grids/gars.js`
  - `packages/core-java/src/main/java/io/github/omcoskun/converttools/coordinates/grid/Gars.java`
- **GEOREF encoding.**
  From `Georef::Forward`.
  - `packages/core-js/src/geodesy/grids/georef.js`
  - `packages/core-java/src/main/java/io/github/omcoskun/converttools/coordinates/grid/Georef.java`
- **Splitting an angle into degrees, minutes and seconds with one rounding.**
  From `DMS::Encode`.
  - `packages/core-js/src/geodesy/formats/dms.js`
  - `packages/core-java/src/main/java/io/github/omcoskun/converttools/coordinates/format/DmsFormat.java`

Some files name GeographicLib without holding ported code: they follow its
rules for reading angles, or they were tested against it. The
transverse Mercator series is written from the formulas in C. F. F. Karney,
"Transverse Mercator with an accuracy of a few nanometers", J. Geodesy 85(8),
475-485 (2011). The integration of geodesics on a triaxial ellipsoid is this
project's own.

### Licence text

The text below is the `LICENSE.txt` of GeographicLib 2.7. The files ported from
geographiclib-js (`angles.js` and `geodesic-*.js`) carry the line "Copyright (c)
2011-2022, Charles Karney" and the same terms. Files ported from the C++ library
carry the years of their own source, or are named in this list only.

```text
The MIT License (MIT).

Copyright (c) 2008-2025, Charles Karney

Permission is hereby granted, free of charge, to any person
obtaining a copy of this software and associated documentation
files (the "Software"), to deal in the Software without
restriction, including without limitation the rights to use, copy,
modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT.  IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.
```

## 2. EPSG Geodetic Parameter Dataset

- Owner: International Association of Oil & Gas Producers (IOGP)
- Source: <https://epsg.org>, version v13.102 (27 August 2026), read with
  PROJ's `projinfo`
- Terms of use: <https://epsg.org/terms-of-use.html>

The codes, names, axis order, units, areas of use and projection parameters of
the coordinate reference systems in this library come from this dataset
(`contracts/crs-catalog.csv` and `contracts/turkiye-crs.csv` in the
repository). The dataset itself is not
part of the packages, only the entries for the systems the library supports.
The axes are given under this library's own field names. PROJ is a tool used
to make the table; none of its code is included.

## 3. Test data in the repository

Not in the npm package and not in the jar:

- `contracts/test-vectors/geodtest-sample.csv`: 1000 rows of C. F. F. Karney,
  "Test set for geodesics", <https://doi.org/10.5281/zenodo.32156>, CC0-1.0.
- `contracts/test-vectors/geod3test-sample.csv`: 1000 rows of C. F. F. Karney's
  test set for geodesics on a triaxial ellipsoid,
  <https://doi.org/10.5281/zenodo.12510796>, CC0-1.0.
