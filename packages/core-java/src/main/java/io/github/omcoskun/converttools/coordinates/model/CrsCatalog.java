package io.github.omcoskun.converttools.coordinates.model;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import io.github.omcoskun.converttools.TextInput;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * The coordinate reference systems of this library, for use inside it; the
 * public calls are {@code CrsTransformer.describe} and {@code isSupported}.
 *
 * <p>Names, axes, datum and areas of use are those of the EPSG dataset
 * v13.102, as PROJ 9.9.0 {@code projinfo} prints them. The tests compare every
 * value with {@code contracts/crs-catalog.csv}.
 */
public final class CrsCatalog {
    private static final Pattern EPSG = Pattern.compile("(?:EPSG:)?(\\d+)");
    private static final String DATUM =
            "World Geodetic System 1984 ensemble";
    private static final Map<Integer, CrsDefinition> DEFINITIONS =
            definitions();
    // The usual spelling, "EPSG:4326", is found without the pattern.
    private static final Map<String, CrsDefinition> BY_CODE =
            DEFINITIONS.values().stream().collect(Collectors.toMap(
                    CrsDefinition::code, Function.identity()));

    /** Every code, ascending by number. */
    public static final List<String> CODES = DEFINITIONS.values().stream()
            .map(CrsDefinition::code)
            .toList();

    private CrsCatalog() {
    }

    /**
     * The system a text such as "EPSG:4326" or "4326" names.
     *
     * @throws ConvertToolsException UNSUPPORTED_CRS when there is none
     */
    public static CrsDefinition find(String value) {
        CrsDefinition byCode = BY_CODE.get(value);
        if (byCode != null) {
            return byCode;
        }
        Matcher matcher = EPSG.matcher(value == null
                ? ""
                : TextInput.upperAscii(TextInput.strip(value)));
        if (!matcher.matches()) {
            throw new ConvertToolsException(ErrorCode.UNSUPPORTED_CRS,
                    "Use an EPSG code such as EPSG:4326."
            );
        }
        int number;
        try {
            number = Integer.parseInt(matcher.group(1));
        } catch (NumberFormatException error) {
            throw new ConvertToolsException(ErrorCode.UNSUPPORTED_CRS,
                    "EPSG code is outside the supported range.",
                    error
            );
        }
        CrsDefinition definition = DEFINITIONS.get(number);
        if (definition == null) {
            throw new ConvertToolsException(ErrorCode.UNSUPPORTED_CRS,
                    "Projection definition is not available: "
                            + "EPSG:"
                            + matcher.group(1)
                            + "."
            );
        }
        return definition;
    }

    /**
     * As {@link #find}, with null when there is none: a point of
     * {@code TurkiyeCrs} should not cost an exception. A number of ten digits
     * and more is left to {@code find}.
     */
    static CrsDefinition findOrNull(String value) {
        CrsDefinition byCode = BY_CODE.get(value);
        if (byCode != null) {
            return byCode;
        }
        Matcher matcher = EPSG.matcher(
                TextInput.upperAscii(TextInput.strip(value)));
        return matcher.matches() && matcher.group(1).length() < 10
                ? DEFINITIONS.get(Integer.valueOf(matcher.group(1)))
                : null;
    }

    private static Map<Integer, CrsDefinition> definitions() {
        Map<Integer, CrsDefinition> result = new TreeMap<>();
        AreaOfUse world = new AreaOfUse(-180, -90, 180, 90);
        add(result, 3857, "WGS 84 / Pseudo-Mercator", CrsKind.PROJECTED,
                new AreaOfUse(-180, -85.06, 180, 85.06));
        add(result, 4326, "WGS 84", CrsKind.GEOGRAPHIC, world);
        add(result, 4978, "WGS 84", CrsKind.GEOCENTRIC, world);
        add(result, 4979, "WGS 84", CrsKind.GEOGRAPHIC_3D, world);
        add(result, 5041, "WGS 84 / UPS North (E,N)", CrsKind.PROJECTED,
                new AreaOfUse(-180, 60, 180, 90));
        add(result, 5042, "WGS 84 / UPS South (E,N)", CrsKind.PROJECTED,
                new AreaOfUse(-180, -90, 180, -60));
        for (int zone = 1; zone <= 60; zone++) {
            double west = 6 * zone - 186;
            double east = west + 6;
            String name = "WGS 84 / UTM zone " + zone;
            // EPSG gives zone 29N, and no other, an area a little larger than
            // the zone.
            add(result, 32600 + zone, name + "N", CrsKind.PROJECTED,
                    zone == 29
                            ? new AreaOfUse(-12.01, 0, east, 84.01)
                            : new AreaOfUse(west, 0, east, 84));
            add(result, 32700 + zone, name + "S", CrsKind.PROJECTED,
                    new AreaOfUse(west, -80, east, 0));
        }
        return Collections.unmodifiableMap(result);
    }

    private static void add(
            Map<Integer, CrsDefinition> result,
            int number,
            String name,
            CrsKind kind,
            AreaOfUse areaOfUse
    ) {
        List<String> axes = switch (kind) {
            case GEOGRAPHIC -> List.of("latitude", "longitude");
            case GEOGRAPHIC_3D -> List.of("latitude", "longitude", "height");
            case GEOCENTRIC -> List.of("x", "y", "z");
            case PROJECTED -> List.of("easting", "northing");
        };
        String unit = switch (kind) {
            case GEOGRAPHIC -> "degree";
            case GEOGRAPHIC_3D -> "degree, metre";
            case GEOCENTRIC, PROJECTED -> "metre";
        };
        result.put(number, new CrsDefinition(
                "EPSG:" + number, name, kind, axes, unit, DATUM, areaOfUse));
    }
}
