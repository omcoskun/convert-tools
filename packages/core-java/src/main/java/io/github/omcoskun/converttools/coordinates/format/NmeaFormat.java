package io.github.omcoskun.converttools.coordinates.format;

import io.github.omcoskun.converttools.ConvertToolsException;
import io.github.omcoskun.converttools.ErrorCode;
import io.github.omcoskun.converttools.TextInput;
import io.github.omcoskun.converttools.coordinates.model.CoordinatePoint;

import java.util.Locale;
import java.util.Objects;
import java.util.regex.Pattern;

import static io.github.omcoskun.converttools.coordinates.core.DecimalText.appendFraction;
import static io.github.omcoskun.converttools.coordinates.core.DecimalText.appendPadded;

/**
 * NMEA 0183 latitude/longitude text: {@code ddmm.mmmm} + N/S and
 * {@code dddmm.mmmm} + E/W. Degrees are padded to 2 or 3 digits and the
 * whole minutes to 2 digits; there is no degree or minute sign. Formatting
 * shares {@link DmsFormat}'s rounding and carry with DDM at the same digit
 * count, so both produce the same digits.
 */
public final class NmeaFormat {
    private static final Pattern NUMBER = Pattern.compile(
            "^\\d+(?:\\.\\d+)?$"
    );

    private NmeaFormat() {
    }

    public static String formatNmea(double value, CoordinateAxis axis) {
        return formatNmea(value, axis, 4);
    }

    /**
     * @param value degrees
     * @param axis latitude or longitude
     * @param minuteDigits 0 to 9
     * @return e.g. {@code 3956.0019N} or {@code 03251.5845E}
     */
    public static String formatNmea(
            double value,
            CoordinateAxis axis,
            int minuteDigits
    ) {
        DmsFormat.validateValue(value, axis);
        DmsFormat.validateDigits(minuteDigits);
        DmsFormat.Parts parts = DmsFormat.encodeParts(
                value,
                60,
                minuteDigits
        );
        int degreeWidth = axis == CoordinateAxis.LONGITUDE ? 3 : 2;
        StringBuilder text = new StringBuilder();
        appendPadded(text, parts.degrees(), degreeWidth);
        appendPadded(text, parts.units(), 2);
        return appendFraction(text, parts.fraction(), minuteDigits)
                .append(DmsFormat.hemisphere(value, axis))
                .toString();
    }

    /**
     * Parses one {@code ddmm.mmmm} + hemisphere field. Accepts
     * {@code 3956.0019N}, {@code 3956.0019,N} and {@code 3956N}, with optional
     * spaces around the fields and any number of minute decimals. Latitude
     * needs exactly two degree digits and longitude exactly three; minutes
     * must be below 60 and a sign is refused.
     *
     * @param value NMEA field text
     * @param axis latitude or longitude
     * @return degrees, negative for S or W
     */
    public static double parse(String value, CoordinateAxis axis) {
        Objects.requireNonNull(value, "value");
        Objects.requireNonNull(axis, "axis");
        String source = TextInput.strip(value);
        if (source.isEmpty()) {
            throw new ConvertToolsException(ErrorCode.INVALID_ANGLE,
                    "NMEA angle is empty."
            );
        }
        String[] fields = source.split(",", -1);
        if (fields.length > 2) {
            throw new ConvertToolsException(ErrorCode.INVALID_ANGLE,
                    "NMEA angle has more than two comma-separated fields."
            );
        }
        String numberText;
        String hemisphereText;
        if (fields.length == 2) {
            numberText = TextInput.strip(fields[0]);
            hemisphereText = TextInput.strip(fields[1]);
        } else {
            int last = source.length() - 1;
            numberText = TextInput.strip(source.substring(0, last));
            hemisphereText = source.substring(last);
            char letter = TextInput.upperAscii(source.charAt(last));
            if (letter < 'A' || letter > 'Z' || !NUMBER.matcher(numberText).matches()) {
                throw new ConvertToolsException(ErrorCode.INVALID_ANGLE,
                        "NMEA angle has no hemisphere letter or has a sign."
                );
            }
        }
        String hemisphere = TextInput.upperAscii(hemisphereText);
        boolean validHemisphere = axis == CoordinateAxis.LATITUDE
                ? "N".equals(hemisphere) || "S".equals(hemisphere)
                : "E".equals(hemisphere) || "W".equals(hemisphere);
        if (!validHemisphere) {
            throw new ConvertToolsException(ErrorCode.INVALID_ANGLE,
                    "NMEA hemisphere does not match the coordinate axis."
            );
        }
        if (!NUMBER.matcher(numberText).matches()) {
            throw new ConvertToolsException(ErrorCode.INVALID_ANGLE,
                    "NMEA angle contains unsupported characters or a sign."
            );
        }
        int point = numberText.indexOf('.');
        int wholeDigits = point < 0 ? numberText.length() : point;
        int expectedDigits = axis == CoordinateAxis.LATITUDE ? 4 : 5;
        if (wholeDigits != expectedDigits) {
            throw new ConvertToolsException(ErrorCode.INVALID_ANGLE,
                    "NMEA " + axis.name().toLowerCase(Locale.ROOT)
                            + " needs " + expectedDigits
                            + " digits before the minute decimal point."
            );
        }
        int degrees = Integer.parseInt(
                numberText.substring(0, expectedDigits - 2)
        );
        double minutes = Double.parseDouble(
                numberText.substring(expectedDigits - 2)
        );
        if (!(minutes < 60)) {
            throw new ConvertToolsException(ErrorCode.INVALID_ANGLE,
                    "NMEA minutes must be in [0, 60)."
            );
        }
        int sign = "S".equals(hemisphere) || "W".equals(hemisphere) ? -1 : 1;
        double result = sign * (degrees + minutes / 60);
        double maximum = axis == CoordinateAxis.LATITUDE ? 90 : 180;
        if (Math.abs(result) > maximum) {
            throw new ConvertToolsException(
                    axis == CoordinateAxis.LATITUDE
                            ? ErrorCode.LATITUDE_OUT_OF_RANGE
                            : ErrorCode.LONGITUDE_OUT_OF_RANGE,
                    axis.name().toLowerCase(Locale.ROOT)
                            + " is outside its valid range."
            );
        }
        return result;
    }

    public static CoordinatePoint parsePair(
            String latitude,
            String longitude
    ) {
        return new CoordinatePoint(
                parse(latitude, CoordinateAxis.LATITUDE),
                parse(longitude, CoordinateAxis.LONGITUDE)
        );
    }
}
