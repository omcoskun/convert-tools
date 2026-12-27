package io.github.omcoskun.converttools;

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
