package io.github.omcoskun.converttools.coordinates.model;

import java.util.List;
import java.util.Objects;

/**
 * What the EPSG dataset says about a coordinate reference system. {@code axes}
 * holds this library's field names in EPSG's own axis order. {@code unit} is
 * "degree", "metre" or, for latitude, longitude and height, "degree, metre".
 */
public record CrsDefinition(
        String code,
        String name,
        CrsKind kind,
        List<String> axes,
        String unit,
        String datum,
        AreaOfUse areaOfUse
) {
    public CrsDefinition {
        Objects.requireNonNull(code, "code");
        Objects.requireNonNull(name, "name");
        Objects.requireNonNull(kind, "kind");
        axes = List.copyOf(axes);
        Objects.requireNonNull(unit, "unit");
        Objects.requireNonNull(datum, "datum");
        Objects.requireNonNull(areaOfUse, "areaOfUse");
    }
}
