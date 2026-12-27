package io.github.omcoskun.converttools.coordinates.model;

import java.util.Collections;
import java.util.EnumMap;
import java.util.Map;
import java.util.Objects;

public record CoordinateResult(
        CoordinatePoint point,
        String dd,
        String dms,
        String ddm,
        String mgrs,
        String utmUps,
        String gars,
        String georef,
        Map<CoordinateFormat, CoordinateResolution> resolution,
        CoordinateSource.Kind sourceKind,
        Double sourceCellMetres,
        Double sourceCellDegrees
) {
    public CoordinateResult {
        Objects.requireNonNull(point, "point");
        Objects.requireNonNull(dd, "dd");
        Objects.requireNonNull(dms, "dms");
        Objects.requireNonNull(ddm, "ddm");
        Objects.requireNonNull(mgrs, "mgrs");
        Objects.requireNonNull(utmUps, "utmUps");
        Objects.requireNonNull(gars, "gars");
        Objects.requireNonNull(georef, "georef");
        // Map.copyOf would iterate in an order that changes with every JVM.
        EnumMap<CoordinateFormat, CoordinateResolution> ordered =
                new EnumMap<>(CoordinateFormat.class);
        Objects.requireNonNull(resolution, "resolution").forEach(
                (format, value) -> ordered.put(
                        Objects.requireNonNull(format, "format"),
                        Objects.requireNonNull(value, "resolution")
                )
        );
        resolution = Collections.unmodifiableMap(ordered);
        Objects.requireNonNull(sourceKind, "sourceKind");
    }

    // Length of a degree of latitude at the equator, where it is shortest.
    private static final double MIN_METRES_PER_DEGREE = 110574;

    /**
     * True when the point stands for a cell larger than the MGRS square
     * written: the extra digits are those of the cell's centre, not a more
     * accurate position.
     */
    public boolean mgrsFinerThanSource() {
        CoordinateResolution mgrsResolution =
                resolution.get(CoordinateFormat.MGRS);
        double cell = mgrsResolution == null ? 0 : mgrsResolution.step();
        return (sourceCellMetres != null && sourceCellMetres > cell)
                || (sourceCellDegrees != null
                && sourceCellDegrees * MIN_METRES_PER_DEGREE > cell);
    }
}
