package io.github.omcoskun.converttools.coordinates.model;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import java.util.Objects;

/**
 * Point produced by a {@code from*} parser, with what the input could
 * resolve. {@code sourceGrid} holds the UTM/UPS coordinates a point was
 * entered with or the centre of the MGRS square it was decoded from, or null.
 */
public record CoordinateSource(
        CoordinatePoint point,
        Kind kind,
        Double cellMetres,
        Double cellDegrees,
        GridCoordinate sourceGrid
) {
    public enum Kind {
        POINT,
        CELL,
        AREA
    }

    public CoordinateSource(
            CoordinatePoint point,
            Kind kind,
            Double cellMetres,
            Double cellDegrees
    ) {
        this(point, kind, cellMetres, cellDegrees, null);
    }

    public CoordinateSource {
        Objects.requireNonNull(point, "point");
        Objects.requireNonNull(kind, "kind");
        if (sourceGrid != null
                && kind != Kind.POINT
                && (kind != Kind.CELL || cellMetres == null)) {
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT,
                    "Only points and grid cells can carry grid coordinates."
            );
        }
        if (cellMetres != null
                && (!Double.isFinite(cellMetres) || cellMetres <= 0)) {
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT,
                    "Cell resolution in metres must be positive."
            );
        }
        if (cellDegrees != null
                && (!Double.isFinite(cellDegrees) || cellDegrees <= 0)) {
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT,
                    "Cell resolution in degrees must be positive."
            );
        }
        if (kind == Kind.POINT
                && (cellMetres != null || cellDegrees != null)) {
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT,
                    "Point sources cannot declare a cell resolution."
            );
        }
        if (kind == Kind.CELL
                && (cellMetres == null) == (cellDegrees == null)) {
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT,
                    "Cell sources require exactly one resolution unit."
            );
        }
        if (kind == Kind.AREA
                && (cellMetres != null || cellDegrees == null)) {
            throw new ConvertToolsException(ErrorCode.INVALID_ARGUMENT,
                    "Area sources require an angular resolution."
            );
        }
    }

    public static CoordinateSource point(CoordinatePoint point) {
        return new CoordinateSource(point, Kind.POINT, null, null);
    }

    /** A point entered as UTM or UPS coordinates. */
    public static CoordinateSource gridPoint(
            CoordinatePoint point,
            GridCoordinate sourceGrid
    ) {
        return new CoordinateSource(
                point,
                Kind.POINT,
                null,
                null,
                Objects.requireNonNull(sourceGrid, "sourceGrid")
        );
    }

    public static CoordinateSource gridCell(
            CoordinatePoint point,
            double cellMetres
    ) {
        return new CoordinateSource(point, Kind.CELL, cellMetres, null);
    }

    /** The centre of an MGRS square with its grid coordinates. */
    public static CoordinateSource gridCell(
            CoordinatePoint point,
            double cellMetres,
            GridCoordinate sourceGrid
    ) {
        return new CoordinateSource(
                point,
                Kind.CELL,
                cellMetres,
                null,
                Objects.requireNonNull(sourceGrid, "sourceGrid")
        );
    }

    public static CoordinateSource angularCell(
            CoordinatePoint point,
            double cellDegrees
    ) {
        return new CoordinateSource(point, Kind.CELL, null, cellDegrees);
    }

    public static CoordinateSource area(
            CoordinatePoint point,
            double cellDegrees
    ) {
        return new CoordinateSource(point, Kind.AREA, null, cellDegrees);
    }
}
