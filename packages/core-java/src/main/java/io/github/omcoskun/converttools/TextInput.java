package io.github.omcoskun.converttools;

import java.util.ArrayList;
import java.util.List;

/**
 * Text rules shared by every parser, for use inside the library. The
 * JavaScript core has the same rules, so a text is accepted or refused alike
 * in both languages: white space is what {@code \s} and {@code trim()} mean in
 * JavaScript (including the no-break space that comes with text pasted from
 * documents), and only the ASCII letters a-z change case. A full
 * {@code toUpperCase()} would turn "ſ" (U+017F) into the south letter S.
 */
public final class TextInput {
    private TextInput() {
    }

    public static boolean isSpace(char c) {
        return switch (c) {
            case '\t', '\n', '\u000B', '\f', '\r', ' ', '\u00A0', '\u1680',
                    '\u2028', '\u2029', '\u202F', '\u205F', '\u3000', '\uFEFF' -> true;
            default -> c >= '\u2000' && c <= '\u200A';
        };
    }

    /** The text without leading and trailing white space. */
    public static String strip(String text) {
        int start = 0;
        int end = text.length();
        while (start < end && isSpace(text.charAt(start))) {
            start++;
        }
        while (end > start && isSpace(text.charAt(end - 1))) {
            end--;
        }
        return text.substring(start, end);
    }

    public static String upperAscii(String text) {
        StringBuilder result = new StringBuilder(text.length());
        for (int index = 0; index < text.length(); index++) {
            result.append(upperAscii(text.charAt(index)));
        }
        return result.toString();
    }

    public static char upperAscii(char c) {
        return c >= 'a' && c <= 'z' ? (char) (c - 'a' + 'A') : c;
    }

    /**
     * True when white space splits the digits of a grid code so that joining
     * them could name another square: "36S VK 880 22000" lost a digit (only two
     * equal halves are clear), and "3 6SVK88" is also a 3 in front of zone 6.
     */
    public static boolean hasSplitDigits(String text) {
        String code = strip(text);
        int zone = 0;
        while (zone < code.length() && isDigit(code.charAt(zone))) {
            zone++;
        }
        int next = zone;
        while (next < code.length() && isSpace(code.charAt(next))) {
            next++;
        }
        if (zone > 0 && next > zone && next < code.length() && isDigit(code.charAt(next))) {
            return true;
        }
        int start = text.length();
        while (start > 0 && !isAsciiLetter(text.charAt(start - 1))) {
            start--;
        }
        int groups = 0;
        int[] lengths = new int[2];
        boolean inGroup = false;
        for (int index = start; index < text.length(); index++) {
            if (isSpace(text.charAt(index))) {
                inGroup = false;
                continue;
            }
            if (!inGroup) {
                groups++;
                inGroup = true;
            }
            if (groups <= 2) {
                lengths[groups - 1]++;
            }
        }
        return groups > 1 && (groups != 2 || lengths[0] != lengths[1]);
    }

    private static boolean isAsciiLetter(char c) {
        char upper = upperAscii(c);
        return upper >= 'A' && upper <= 'Z';
    }

    /** The parts of a text between white space, at least one, which can be empty. */
    public static List<String> fields(String text) {
        List<String> fields = new ArrayList<>();
        String source = strip(text);
        int start = 0;
        for (int index = 0; index < source.length(); index++) {
            if (isSpace(source.charAt(index))) {
                if (index > start) {
                    fields.add(source.substring(start, index));
                }
                start = index + 1;
            }
        }
        fields.add(source.substring(start));
        return fields;
    }

    /** Upper-case text without any white space. */
    public static String compactCode(String text) {
        StringBuilder result = new StringBuilder(text.length());
        for (int index = 0; index < text.length(); index++) {
            char c = text.charAt(index);
            if (!isSpace(c)) {
                result.append(upperAscii(c));
            }
        }
        return result.toString();
    }

    public static boolean isDigit(char c) {
        return c >= '0' && c <= '9';
    }
}
